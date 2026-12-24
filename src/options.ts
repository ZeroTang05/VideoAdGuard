/**
 * 扩展独立设置页控制器：
 * - 管理三平台（B 站 / 抖音 / 小红书）本机外部黑名单（查询、添加、单条解除、JSON 导入/导出）；
 * - 管理多源主备共享后端节点与 `/health` 连通性测试；
 * - 提供功能介绍、众包流程与官网/GitHub 入口。
 */
import { BilibiliService } from './services/bilibili';
import {
  CLOUD_CACHE_PRESETS,
  DEFAULT_CLOUD_CACHE_ORIGINS,
  addCloudCacheOrigin,
  loadCloudCacheOrigins,
  promoteCloudCacheOrigin,
  removeCloudCacheOrigin,
  saveCloudCacheOrigins,
} from './services/cloud-config';
import { WhitelistService } from './services/whitelist';
import type { UPWhitelistConfig } from './types/whitelist';
import { normalizeErrorForUser } from './utils/errors';
import { loadFeatureFlags } from './utils/feature-flags';
import { DEBUG_MODE_STORAGE_KEY } from './utils/logger';
import {
  type BlocklistPlatform,
  type LocalBlocklistData,
  type SharedBlocklistCounts,
  buildProfileUrl,
  localBlockStorageKey,
  normalizeBlockAuthorId,
  parseBlocklistBackup,
  parseBlocklistFromStorage,
  serializeBlocklistBackup,
} from './utils/local-blocklist';

const PAGE_SIZE = 20;

const PLATFORM_LABEL: Record<BlocklistPlatform, string> = {
  bilibili: 'B 站',
  douyin: '抖音',
  xiaohongshu: '小红书',
};

const PLATFORM_BADGE_CLASS: Record<BlocklistPlatform, string> = {
  bilibili: 'badge-bili',
  douyin: 'badge-douyin',
  xiaohongshu: 'badge-xhs',
};

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

function compactId(id: string, maxLen = 28): string {
  if (id.length <= maxLen) return id;
  return `${id.slice(0, 14)}…${id.slice(-10)}`;
}

document.addEventListener('DOMContentLoaded', () => {
  const version = chrome.runtime.getManifest?.().version || '2.0.4';
  el('extVersion').textContent = `v${version}`;

  const toastEl = el<HTMLDivElement>('toast');
  let toastTimer: number | null = null;
  function showToast(text: string, isError = false): void {
    toastEl.textContent = text;
    toastEl.className = `toast show${isError ? ' error' : ''}`;
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove('show');
      toastTimer = null;
    }, 2400);
  }

  // 侧边栏导航切换
  const navBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.nav-btn[data-tab]'));
  const views = Array.from(document.querySelectorAll<HTMLElement>('.view'));
  for (const btn of navBtns) {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      if (!target) return;
      navBtns.forEach((b) => b.classList.toggle('active', b === btn));
      views.forEach((v) => v.classList.toggle('active', v.id === `view-${target}`));
    });
  }

  // ==================== 1. 外部黑名单管理 ====================
  let localData: LocalBlocklistData = { bilibili: [], douyin: [], xiaohongshu: [] };
  let sharedCounts: SharedBlocklistCounts = { bilibili: 0, douyin: 0, xiaohongshu: 0 };
  let currentPage = 1;

  const filterPlatformEl = el<HTMLSelectElement>('filterBlockPlatform');
  const filterQueryEl = el<HTMLInputElement>('filterBlockQuery');
  const blocklistContainer = el<HTMLDivElement>('blocklistContainer');
  const paginationEl = el<HTMLDivElement>('blocklistPagination');
  const pageInfoEl = el<HTMLSpanElement>('blocklistPageInfo');
  const prevBtn = el<HTMLButtonElement>('blocklistPrevBtn');
  const nextBtn = el<HTMLButtonElement>('blocklistNextBtn');

  async function refreshBlocklist(): Promise<void> {
    const stored = await chrome.storage.local.get(null);
    const parsed = parseBlocklistFromStorage(stored);
    localData = parsed.local;
    sharedCounts = parsed.sharedCounts;
    renderBlocklist();
  }

  function renderBlocklist(): void {
    const totalLocal = localData.bilibili.length + localData.douyin.length + localData.xiaohongshu.length;
    el('navLocalCount').textContent = String(totalLocal);
    el('statLocalTotal').textContent = String(totalLocal);
    el('statBiliLocal').textContent = String(localData.bilibili.length);
    el('statDouyinLocal').textContent = String(localData.douyin.length);
    el('statXhsLocal').textContent = String(localData.xiaohongshu.length);
    el('statBiliShared').textContent = String(sharedCounts.bilibili);
    el('statDouyinShared').textContent = String(sharedCounts.douyin);
    el('statXhsShared').textContent = String(sharedCounts.xiaohongshu);

    const pf = filterPlatformEl.value as 'all' | BlocklistPlatform;
    const query = filterQueryEl.value.trim().toLowerCase();

    const rows: Array<{ platform: BlocklistPlatform; authorId: string }> = [];
    const platforms: BlocklistPlatform[] = pf === 'all' ? ['bilibili', 'douyin', 'xiaohongshu'] : [pf];
    for (const p of platforms) {
      for (const authorId of localData[p]) {
        if (query && !authorId.toLowerCase().includes(query)) continue;
        rows.push({ platform: p, authorId });
      }
    }

    blocklistContainer.innerHTML = '';
    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = totalLocal === 0 ? '本机外部黑名单暂无账号' : '没有匹配的账号记录';
      blocklistContainer.appendChild(empty);
      paginationEl.style.display = 'none';
      return;
    }

    const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;
    const pageRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

    for (const row of pageRows) {
      const item = document.createElement('div');
      item.className = 'list-row';

      const left = document.createElement('div');
      left.className = 'list-row-left';

      const badge = document.createElement('span');
      badge.className = `badge ${PLATFORM_BADGE_CLASS[row.platform]}`;
      badge.textContent = PLATFORM_LABEL[row.platform];

      const code = document.createElement('span');
      code.className = 'id-code';
      code.textContent = compactId(row.authorId);
      code.title = row.authorId;

      left.append(badge, code);

      const actions = document.createElement('div');
      actions.className = 'list-row-actions';

      const profileLink = document.createElement('a');
      profileLink.className = 'btn btn-sm';
      profileLink.href = buildProfileUrl(row.platform, row.authorId);
      profileLink.target = '_blank';
      profileLink.rel = 'noopener noreferrer';
      profileLink.textContent = '主页 ↗';
      profileLink.style.display = 'inline-flex';
      profileLink.style.alignItems = 'center';

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-danger btn-sm';
      removeBtn.textContent = '解除屏蔽';
      removeBtn.addEventListener('click', async () => {
        await chrome.storage.local.remove(localBlockStorageKey(row.platform, row.authorId));
        showToast(`已解除屏蔽：${compactId(row.authorId, 20)}`);
        await refreshBlocklist();
      });

      actions.append(profileLink, removeBtn);
      item.append(left, actions);
      blocklistContainer.appendChild(item);
    }

    paginationEl.style.display = totalPages > 1 ? 'flex' : 'none';
    pageInfoEl.textContent = `共 ${rows.length} 个账号 · 第 ${currentPage} / ${totalPages} 页`;
    prevBtn.disabled = currentPage <= 1;
    nextBtn.disabled = currentPage >= totalPages;
  }

  filterPlatformEl.addEventListener('change', () => { currentPage = 1; renderBlocklist(); });
  filterQueryEl.addEventListener('input', () => { currentPage = 1; renderBlocklist(); });
  prevBtn.addEventListener('click', () => { if (currentPage > 1) { currentPage -= 1; renderBlocklist(); } });
  nextBtn.addEventListener('click', () => { currentPage += 1; renderBlocklist(); });

  el<HTMLFormElement>('addBlockForm').addEventListener('submit', async (evt) => {
    evt.preventDefault();
    const platform = el<HTMLSelectElement>('addBlockPlatform').value as BlocklistPlatform;
    const input = el<HTMLInputElement>('addBlockInput');
    const authorId = normalizeBlockAuthorId(platform, input.value);
    if (!authorId) {
      showToast('账号 ID 或主页链接格式无效', true);
      return;
    }
    await chrome.storage.local.set({ [localBlockStorageKey(platform, authorId)]: true });
    input.value = '';
    showToast(`已加入本机黑名单（${PLATFORM_LABEL[platform]}）`);
    await refreshBlocklist();
  });

  el<HTMLButtonElement>('exportBlocklistBtn').addEventListener('click', () => {
    const json = serializeBlocklistBackup(localData);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `videoaiguard-blocklist-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出本机外部黑名单备份');
  });

  const importFileInput = el<HTMLInputElement>('importBlocklistFile');
  el<HTMLButtonElement>('importBlocklistBtn').addEventListener('click', () => {
    importFileInput.value = '';
    importFileInput.click();
  });
  importFileInput.addEventListener('change', async () => {
    const file = importFileInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseBlocklistBackup(text);
      const updates: Record<string, true> = {};
      for (const id of imported.bilibili) updates[localBlockStorageKey('bilibili', id)] = true;
      for (const id of imported.douyin) updates[localBlockStorageKey('douyin', id)] = true;
      for (const id of imported.xiaohongshu) updates[localBlockStorageKey('xiaohongshu', id)] = true;
      const count = Object.keys(updates).length;
      if (count === 0) {
        showToast('备份文件中没有可导入的有效账号', true);
        return;
      }
      await chrome.storage.local.set(updates);
      showToast(`已合并导入 ${count} 个黑名单账号`);
      await refreshBlocklist();
    } catch (error) {
      showToast(error instanceof Error ? error.message : '导入失败', true);
    }
  });

  // ==================== 2. 多源共享后端管理 ====================
  let cloudOrigins: string[] = [...DEFAULT_CLOUD_CACHE_ORIGINS];
  const backendUrlInput = el<HTMLInputElement>('backendUrlInput');
  const backendListContainer = el<HTMLDivElement>('backendListContainer');
  const backendPresetButtons = el<HTMLDivElement>('backendPresetButtons');

  function renderBackendPresets(): void {
    backendPresetButtons.innerHTML = '';
    for (const preset of CLOUD_CACHE_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm';
      btn.textContent = `${preset.fallbackName} (${preset.origin.replace(/^https?:\/\//, '')})`;
      btn.addEventListener('click', () => {
        backendUrlInput.value = preset.origin;
      });
      backendPresetButtons.appendChild(btn);
    }
  }

  function renderBackendList(): void {
    el('navBackendCount').textContent = String(cloudOrigins.length);
    backendListContainer.innerHTML = '';
    cloudOrigins.forEach((origin, index) => {
      const isPrimary = index === 0;
      const row = document.createElement('div');
      row.className = 'list-row';

      const left = document.createElement('div');
      left.className = 'list-row-left';

      const badge = document.createElement('span');
      badge.className = `badge ${isPrimary ? 'badge-primary' : 'badge-backup'}`;
      badge.textContent = isPrimary ? '主用' : `备用 ${index}`;

      const urlSpan = document.createElement('span');
      urlSpan.className = 'id-code';
      urlSpan.textContent = origin;
      urlSpan.title = origin;

      left.append(badge, urlSpan);

      const actions = document.createElement('div');
      actions.className = 'list-row-actions';

      const testBtn = document.createElement('button');
      testBtn.type = 'button';
      testBtn.className = 'btn btn-sm';
      testBtn.textContent = '连通性测试';
      testBtn.addEventListener('click', async () => {
        testBtn.disabled = true;
        try {
          const response = await chrome.runtime.sendMessage({
            type: 'CLOUD_CACHE_HEALTH_CHECK',
            payload: { origin },
          }) as { success?: boolean; error?: string };
          if (response?.success) {
            showToast(`连接正常：${origin}`);
          } else {
            showToast(`连接失败：${response?.error || origin}`, true);
          }
        } catch (error) {
          showToast(`连接失败：${normalizeErrorForUser(error, 'network')}`, true);
        } finally {
          testBtn.disabled = false;
        }
      });
      actions.appendChild(testBtn);

      if (!isPrimary) {
        const promoteBtn = document.createElement('button');
        promoteBtn.type = 'button';
        promoteBtn.className = 'btn btn-sm';
        promoteBtn.textContent = '设为主用';
        promoteBtn.addEventListener('click', async () => {
          cloudOrigins = await saveCloudCacheOrigins(promoteCloudCacheOrigin(cloudOrigins, origin));
          renderBackendList();
          showToast('已设为主用节点');
        });
        actions.appendChild(promoteBtn);
      }

      if (cloudOrigins.length > 1) {
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn btn-danger btn-sm';
        removeBtn.textContent = '移除';
        removeBtn.addEventListener('click', async () => {
          cloudOrigins = await saveCloudCacheOrigins(removeCloudCacheOrigin(cloudOrigins, origin));
          renderBackendList();
          showToast('已移除共享后端');
        });
        actions.appendChild(removeBtn);
      }

      row.append(left, actions);
      backendListContainer.appendChild(row);
    });
  }

  async function handleAddBackend(asPrimary: boolean): Promise<void> {
    const result = addCloudCacheOrigin(cloudOrigins, backendUrlInput.value, asPrimary);
    if (result.error === 'invalid') {
      showToast('地址无效：远程需使用 https://，本机可使用 http://127.0.0.1:端口', true);
      return;
    }
    if (result.error === 'duplicate') {
      showToast('该共享后端已在列表中', true);
      return;
    }
    cloudOrigins = await saveCloudCacheOrigins(result.origins);
    backendUrlInput.value = '';
    renderBackendList();
    showToast(asPrimary ? '已添加为主用后端' : '已添加为备用后端');
  }

  el<HTMLButtonElement>('addPrimaryBackendBtn').addEventListener('click', () => { void handleAddBackend(true); });
  el<HTMLButtonElement>('addBackupBackendBtn').addEventListener('click', () => { void handleAddBackend(false); });
  el<HTMLButtonElement>('resetBackendsBtn').addEventListener('click', async () => {
    cloudOrigins = await saveCloudCacheOrigins([...DEFAULT_CLOUD_CACHE_ORIGINS]);
    backendUrlInput.value = '';
    renderBackendList();
    showToast('已恢复官方默认共享后端');
  });

  // ==================== 2. UP 主白名单管理 ====================
  let whitelistConfig: UPWhitelistConfig = { enabled: false, whitelistedUPs: [] };
  const enableWhitelistToggle = el<HTMLInputElement>('enableWhitelistToggle');
  const addWhitelistForm = el<HTMLFormElement>('addWhitelistForm');
  const addWhitelistInput = el<HTMLInputElement>('addWhitelistInput');
  const addWhitelistBtn = el<HTMLButtonElement>('addWhitelistBtn');
  const filterWhitelistQuery = el<HTMLInputElement>('filterWhitelistQuery');
  const whitelistContainer = el<HTMLDivElement>('whitelistContainer');

  function renderWhitelist(): void {
    el('navWhitelistCount').textContent = String(whitelistConfig.whitelistedUPs.length);
    enableWhitelistToggle.checked = whitelistConfig.enabled;

    const query = filterWhitelistQuery.value.trim().toLowerCase();
    const list = whitelistConfig.whitelistedUPs.filter((up) => (
      !query || up.name.toLowerCase().includes(query) || up.uid.toLowerCase().includes(query)
    ));

    whitelistContainer.innerHTML = '';
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = whitelistConfig.whitelistedUPs.length === 0
        ? '暂无白名单 UP 主。可在上方输入 UID 或主页链接添加。'
        : '当前筛选条件下没有匹配的 UP 主。';
      whitelistContainer.appendChild(empty);
      return;
    }

    for (const up of list) {
      const row = document.createElement('div');
      row.className = 'list-row';

      const left = document.createElement('div');
      left.className = 'list-row-left';

      const badge = document.createElement('span');
      badge.className = 'badge badge-bili';
      badge.textContent = up.name || `UID ${up.uid}`;

      const code = document.createElement('span');
      code.className = 'id-code';
      code.textContent = `UID: ${up.uid}`;
      code.title = up.uid;

      left.append(badge, code);

      const actions = document.createElement('div');
      actions.className = 'list-row-actions';

      const profileLink = document.createElement('a');
      profileLink.className = 'btn btn-sm';
      profileLink.href = buildProfileUrl('bilibili', up.uid);
      profileLink.target = '_blank';
      profileLink.rel = 'noopener noreferrer';
      profileLink.style.textDecoration = 'none';
      profileLink.style.display = 'inline-flex';
      profileLink.style.alignItems = 'center';
      profileLink.textContent = '主页';
      actions.appendChild(profileLink);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-danger btn-sm';
      removeBtn.textContent = '移除';
      removeBtn.addEventListener('click', async () => {
        await WhitelistService.removeFromWhitelist(up.uid);
        await refreshWhitelist();
        showToast(`已从白名单移除 ${up.name || up.uid}`);
      });
      actions.appendChild(removeBtn);

      row.append(left, actions);
      whitelistContainer.appendChild(row);
    }
  }

  async function refreshWhitelist(): Promise<void> {
    whitelistConfig = await WhitelistService.getConfig();
    renderWhitelist();
  }

  enableWhitelistToggle.addEventListener('change', async () => {
    await WhitelistService.setEnabled(enableWhitelistToggle.checked);
    whitelistConfig.enabled = enableWhitelistToggle.checked;
    showToast(enableWhitelistToggle.checked ? '已启用 UP 主白名单' : '已关闭 UP 主白名单');
  });

  filterWhitelistQuery.addEventListener('input', () => {
    renderWhitelist();
  });

  addWhitelistForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const uid = normalizeBlockAuthorId('bilibili', addWhitelistInput.value);
    if (!uid) {
      showToast('请输入有效的 B 站 UP 主 UID 或主页链接', true);
      return;
    }

    addWhitelistBtn.disabled = true;
    try {
      const upInfo = await BilibiliService.getUpInfo(uid);
      const added = await WhitelistService.addToWhitelist({ uid, name: upInfo.name });
      if (added) {
        addWhitelistInput.value = '';
        await refreshWhitelist();
        showToast(`已将 ${upInfo.name}（${uid}）加入白名单`);
      } else {
        showToast('该 UP 主已在白名单中', true);
      }
    } catch (error) {
      showToast(normalizeErrorForUser(error, 'whitelist'), true);
    } finally {
      addWhitelistBtn.disabled = false;
    }
  });

  // ==================== 3. 功能偏好（封面角标 / 评论屏蔽 / 调试日志） ====================
  const showAdCardToggle = el<HTMLInputElement>('showAdCardLabelToggle');
  const showAiCardToggle = el<HTMLInputElement>('showAiCardLabelToggle');
  const showAdCardRow = el<HTMLLabelElement>('showAdCardLabelRow');
  const showAiCardRow = el<HTMLLabelElement>('showAiCardLabelRow');
  const showAdCardDesc = el<HTMLDivElement>('showAdCardLabelDesc');
  const showAiCardDesc = el<HTMLDivElement>('showAiCardLabelDesc');

  const commentPlatformGroupLabel = el<HTMLDivElement>('commentPlatformGroupLabel');
  const enableBiliCommentToggle = el<HTMLInputElement>('enableBiliCommentToggle');
  const enableDouyinCommentToggle = el<HTMLInputElement>('enableDouyinCommentToggle');
  const enableXhsCommentToggle = el<HTMLInputElement>('enableXhsCommentToggle');
  const enableBiliCommentRow = el<HTMLLabelElement>('enableBiliCommentRow');
  const enableDouyinCommentRow = el<HTMLLabelElement>('enableDouyinCommentRow');
  const enableXhsCommentRow = el<HTMLLabelElement>('enableXhsCommentRow');

  const enableSharedBlocklistToggle = el<HTMLInputElement>('enableSharedBlocklistToggle');
  const enableSharedBlocklistRow = el<HTMLLabelElement>('enableSharedBlocklistRow');
  const enableSharedBlocklistDesc = el<HTMLDivElement>('enableSharedBlocklistDesc');

  const enableSharedBlocklistUploadToggle = el<HTMLInputElement>('enableSharedBlocklistUploadToggle');
  const enableSharedBlocklistUploadRow = el<HTMLLabelElement>('enableSharedBlocklistUploadRow');
  const enableSharedBlocklistUploadDesc = el<HTMLDivElement>('enableSharedBlocklistUploadDesc');

  const enableBiliOfficialAiScanToggle = el<HTMLInputElement>('enableBiliOfficialAiScanToggle');
  const enableBiliOfficialAiScanRow = el<HTMLLabelElement>('enableBiliOfficialAiScanRow');
  const enableBiliOfficialAiScanDesc = el<HTMLDivElement>('enableBiliOfficialAiScanDesc');

  const debugModeToggle = el<HTMLInputElement>('debugModeToggle');

  async function refreshDisplaySettings(): Promise<void> {
    const [flags, debugStored] = await Promise.all([
      loadFeatureFlags(),
      chrome.storage.local.get([DEBUG_MODE_STORAGE_KEY]),
    ]);

    showAdCardToggle.checked = flags.showAdCardLabel;
    showAdCardToggle.disabled = !flags.enableAdDetection;
    showAdCardRow.classList.toggle('disabled', !flags.enableAdDetection);
    showAdCardDesc.textContent = flags.enableAdDetection
      ? '在首页、搜索、热门与动态页的视频封面左上角显示广告标签，不影响播放页检测与跳过'
      : '请先在弹窗中开启「开启广告检测」';

    showAiCardToggle.checked = flags.showAiCardLabel;
    showAiCardToggle.disabled = !flags.enableAiScriptDetection;
    showAiCardRow.classList.toggle('disabled', !flags.enableAiScriptDetection);
    showAiCardDesc.textContent = flags.enableAiScriptDetection
      ? '在首页、搜索、热门与动态页的视频封面左上角显示 AI 文案评分与标注，不影响播放页检测'
      : '请先在弹窗中开启「AI 文案检测」';

    const commentMasterOn = flags.enableAiCommentBlocking;
    commentPlatformGroupLabel.textContent = commentMasterOn
      ? '生效平台'
      : '生效平台（请先在弹窗中开启「AI 评论屏蔽」）';

    enableBiliCommentToggle.checked = flags.enableBilibiliCommentBlocking;
    enableBiliCommentToggle.disabled = !commentMasterOn;
    enableBiliCommentRow.classList.toggle('disabled', !commentMasterOn);

    enableDouyinCommentToggle.checked = flags.enableDouyinCommentBlocking;
    enableDouyinCommentToggle.disabled = !commentMasterOn;
    enableDouyinCommentRow.classList.toggle('disabled', !commentMasterOn);

    enableXhsCommentToggle.checked = flags.enableXiaohongshuCommentBlocking;
    enableXhsCommentToggle.disabled = !commentMasterOn;
    enableXhsCommentRow.classList.toggle('disabled', !commentMasterOn);

    enableSharedBlocklistToggle.checked = flags.enableSharedBlocklist;
    enableSharedBlocklistToggle.disabled = !commentMasterOn;
    enableSharedBlocklistRow.classList.toggle('disabled', !commentMasterOn);
    enableSharedBlocklistDesc.textContent = commentMasterOn
      ? '仅拉取社区公开屏蔽名单；关闭后仅使用本机外部黑名单，不再拉取共享名单'
      : '请先在弹窗中开启「AI 评论屏蔽」';

    const sharedUploadAllowed = commentMasterOn && flags.enableSharedBlocklist;
    enableSharedBlocklistUploadToggle.checked = flags.enableSharedBlocklistUpload;
    enableSharedBlocklistUploadToggle.disabled = !sharedUploadAllowed;
    enableSharedBlocklistUploadRow.classList.toggle('disabled', !sharedUploadAllowed);
    enableSharedBlocklistUploadDesc.textContent = sharedUploadAllowed
      ? '将主动标记的评论或主页公开文本发送至共享后端与 MiniMax 复核模型用于改进社区屏蔽池；关闭后仅保存在本机'
      : '请先开启「AI 评论屏蔽」与「同步公开社区共享屏蔽池」';

    const biliScanAllowed = commentMasterOn && flags.enableBilibiliCommentBlocking;
    enableBiliOfficialAiScanToggle.checked = flags.enableBilibiliOfficialAiScan;
    enableBiliOfficialAiScanToggle.disabled = !biliScanAllowed;
    enableBiliOfficialAiScanRow.classList.toggle('disabled', !biliScanAllowed);
    enableBiliOfficialAiScanDesc.textContent = biliScanAllowed
      ? '在 B 站评论区低频识别官方已标注的 AI 账号并自动屏蔽；关闭后不影响本地和共享名单'
      : '请先开启「AI 评论屏蔽」与 B 站分平台开关';

    debugModeToggle.checked = debugStored[DEBUG_MODE_STORAGE_KEY] === true;
  }

  showAdCardToggle.addEventListener('change', async () => {
    await chrome.storage.local.set({ showAdCardLabel: showAdCardToggle.checked });
    showToast(showAdCardToggle.checked ? '已开启封面广告标识' : '已关闭封面广告标识');
  });

  showAiCardToggle.addEventListener('change', async () => {
    await chrome.storage.local.set({ showAiCardLabel: showAiCardToggle.checked });
    showToast(showAiCardToggle.checked ? '已开启封面 AI 分数' : '已关闭封面 AI 分数');
  });

  enableBiliCommentToggle.addEventListener('change', async () => {
    await chrome.storage.local.set({ enableBilibiliCommentBlocking: enableBiliCommentToggle.checked });
    showToast(enableBiliCommentToggle.checked ? '已开启 B 站评论与主页屏蔽' : '已关闭 B 站评论与主页屏蔽');
  });

  enableDouyinCommentToggle.addEventListener('change', async () => {
    await chrome.storage.local.set({ enableDouyinCommentBlocking: enableDouyinCommentToggle.checked });
    showToast(enableDouyinCommentToggle.checked ? '已开启抖音评论与主页屏蔽' : '已关闭抖音评论与主页屏蔽');
  });

  enableXhsCommentToggle.addEventListener('change', async () => {
    await chrome.storage.local.set({ enableXiaohongshuCommentBlocking: enableXhsCommentToggle.checked });
    showToast(enableXhsCommentToggle.checked ? '已开启小红书评论与主页屏蔽' : '已关闭小红书评论与主页屏蔽');
  });

  enableSharedBlocklistToggle.addEventListener('change', async () => {
    await chrome.storage.local.set({ enableSharedBlocklist: enableSharedBlocklistToggle.checked });
    showToast(enableSharedBlocklistToggle.checked
      ? '已开启社区共享屏蔽池同步'
      : '已关闭社区共享屏蔽池，仅使用本机黑名单');
  });

  enableSharedBlocklistUploadToggle.addEventListener('change', async () => {
    await chrome.storage.local.set({ enableSharedBlocklistUpload: enableSharedBlocklistUploadToggle.checked });
    showToast(enableSharedBlocklistUploadToggle.checked
      ? '已开启社区标记复核上传'
      : '已关闭社区标记复核上传，标记仅保存于本机');
  });

  enableBiliOfficialAiScanToggle.addEventListener('change', async () => {
    await chrome.storage.local.set({ enableBilibiliOfficialAiScan: enableBiliOfficialAiScanToggle.checked });
    showToast(enableBiliOfficialAiScanToggle.checked ? '已开启 B 站官方 AI 账号后台巡检' : '已关闭 B 站官方 AI 账号后台巡检');
  });

  debugModeToggle.addEventListener('change', async () => {
    await chrome.storage.local.set({ [DEBUG_MODE_STORAGE_KEY]: debugModeToggle.checked });
    showToast(debugModeToggle.checked ? '已启用调试日志' : '已关闭调试日志');
  });

  // 监听存储变更（例如用户在 B 站/抖音/小红书刚拉黑了一个账号，或切换了主开关，设置页自动同步刷新）
  chrome.storage.onChanged.addListener((_changes, area) => {
    if (area !== 'local') return;
    void refreshBlocklist();
    void refreshWhitelist();
    void refreshDisplaySettings();
  });

  renderBackendPresets();
  void (async () => {
    cloudOrigins = await loadCloudCacheOrigins();
    renderBackendList();
    await Promise.all([refreshBlocklist(), refreshWhitelist(), refreshDisplaySettings()]);
  })();
});
