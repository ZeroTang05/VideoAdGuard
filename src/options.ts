/**
 * 扩展独立设置页控制器：
 * - 管理三平台（B 站 / 抖音 / 小红书）本机外部黑名单（查询、添加、单条解除、JSON 导入/导出）；
 * - 管理多源主备共享后端节点与 `/health` 连通性测试；
 * - 提供功能介绍、众包流程与官网/GitHub 入口。
 */
import {
  CLOUD_CACHE_PRESETS,
  DEFAULT_CLOUD_CACHE_ORIGINS,
  addCloudCacheOrigin,
  loadCloudCacheOrigins,
  promoteCloudCacheOrigin,
  removeCloudCacheOrigin,
  saveCloudCacheOrigins,
} from './services/cloud-config';
import { normalizeErrorForUser } from './utils/errors';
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
  const version = chrome.runtime.getManifest?.().version || '2.0.3';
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

  // 监听存储变更（例如用户在 B 站/抖音/小红书刚拉黑了一个账号，设置页自动同步刷新）
  chrome.storage.onChanged.addListener((_changes, area) => {
    if (area !== 'local') return;
    void refreshBlocklist();
  });

  renderBackendPresets();
  void (async () => {
    cloudOrigins = await loadCloudCacheOrigins();
    renderBackendList();
    await refreshBlocklist();
  })();
});
