/**
 * 小红书与抖音网页端评论屏蔽隔离世界控制器。
 * 受 AI 评论屏蔽总开关（enableAiCommentBlocking）驱动：
 * - 与页面主世界脚本同步黑名单，完成渲染前过滤；
 * - 平时不向评论行插入额外 DOM，只在展开抖音/小红书原生「举报评论」菜单时，
 *   将三分类屏蔽入口直接插入到「举报评论」下方；
 * - 点击标记后零延迟本机屏蔽持久化，后台异步上报至共享后端多平台接口。
 */
import './utils/logger';
import { CloudCacheService } from './services/cloud-cache';
import type { CommentBlockCategory } from './utils/comment-replies';
import { isCommentBlockingEnabledForPlatform, loadFeatureFlags } from './utils/feature-flags';
import {
  SOCIAL_COMMENT_INDEX_EVENT,
  SOCIAL_COMMENT_RULES_EVENT,
  SocialCommentMeta,
  SocialPlatform,
  detectSocialPlatform,
  extractDouyinCommentIdFromTooltipId,
  extractDouyinSecUidFromHref,
  extractXhsUserIdFromHref,
  normalizeXhsId,
} from './utils/social-comments';

const COMMENT_MENU_ACTIONS: ReadonlyArray<{ category: CommentBlockCategory; label: string; shortLabel: string }> = [
  { category: 'ai', label: '标记 AI 评论', shortLabel: 'AI 评论' },
  { category: 'ad', label: '标记广告号', shortLabel: '广告号' },
  { category: 'scam', label: '标记诈骗引流', shortLabel: '诈骗引流' },
];

const HIDDEN_ATTR = 'data-vag-social-comment-hidden';
const NATIVE_MENU_ITEM_ATTR = 'data-vag-social-native-menu-item';
const DOUYIN_REPORT_SELECTOR = '[data-e2e="video-comment-more-report"]';
const XHS_MENU_WRAPPER_SELECTOR = '.menu-wrapper';
const XHS_MENU_ITEM_SELECTOR = '.menu-wrapper > .menu-item';
const REPORT_LABEL_TEXT = '举报评论';
const STYLE_ID = 'vag-social-comment-style';
const SHARED_SYNC_MS = 120_000;
const SCAN_DEBOUNCE_MS = 120;
const XHS_INTERACTION_TTL_MS = 5_000;
const MAX_META_ENTRIES = 2_000;

const platform = detectSocialPlatform(location.hostname);

if (platform) {
  initSocialCommentControls(platform);
}

function categoryShortLabel(category: CommentBlockCategory): string {
  return COMMENT_MENU_ACTIONS.find(item => item.category === category)?.shortLabel ?? 'AI 评论';
}

/** 复制 Vue scoped CSS 的 data-v-* 属性，使注入项完整继承原生菜单样式。 */
function copyVueScopeAttributes(source: Element | null, target: Element): void {
  if (!source) return;
  for (const attr of Array.from(source.attributes)) {
    if (attr.name.startsWith('data-v-')) {
      target.setAttribute(attr.name, attr.value);
    }
  }
}

/** 找出小红书 .menu-wrapper 中文本为「举报评论」的原生菜单项。 */
function findXhsReportMenuItems(root: ParentNode = document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(XHS_MENU_ITEM_SELECTOR)).filter(
    (item) => !item.hasAttribute(NATIVE_MENU_ITEM_ATTR) && item.textContent?.trim() === REPORT_LABEL_TEXT,
  );
}

/** 当小红书菜单以 Teleport 渲染在评论节点之外时，按几何距离找最近的可见评论行兜底。 */
function findNearestCommentRow(anchor: HTMLElement, rowSelector: string): HTMLElement | null {
  const anchorRect = anchor.getBoundingClientRect();
  if (anchorRect.width === 0 && anchorRect.height === 0) return null;
  const anchorY = anchorRect.top;
  const anchorX = anchorRect.left;

  let bestRow: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const row of Array.from(document.querySelectorAll<HTMLElement>(rowSelector))) {
    const rect = row.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const dy = anchorY >= rect.top && anchorY <= rect.bottom
      ? 0
      : Math.min(Math.abs(anchorY - rect.top), Math.abs(anchorY - rect.bottom));
    const dx = anchorX >= rect.left && anchorX <= rect.right
      ? 0
      : Math.min(Math.abs(anchorX - rect.left), Math.abs(anchorX - rect.right));
    const score = dy * 4 + dx;
    if (score < bestScore) {
      bestScore = score;
      bestRow = row;
    }
  }
  return bestScore <= 260 ? bestRow : null;
}

function initSocialCommentControls(currentPlatform: SocialPlatform): void {
  const localPrefix = `socialCommentBlocked:${currentPlatform}:`;
  const sharedKey = `socialCommentShared:${currentPlatform}`;
  const rowSelector = currentPlatform === 'xiaohongshu' ? '.comment-item' : '[data-e2e="comment-item"]';

  let enabled = false;
  let sharedBlocklistEnabled = true;
  let sharedUploadEnabled = false;
  let scanFrame = 0;
  let scanTimer: number | null = null;
  let menuFrame = 0;
  let lastSharedSync = 0;
  let sharedEndpointUnsupported = false;
  let lastInteractedXhsRow: HTMLElement | null = null;
  let lastInteractedXhsAt = 0;
  let local = new Set<string>();
  let shared = new Set<string>();
  const hiddenRows = new Set<HTMLElement>();
  const nativeMenus = new Map<HTMLElement, HTMLElement[]>();
  const metaByCommentId = new Map<string, SocialCommentMeta>();
  const metaByAuthorId = new Map<string, SocialCommentMeta>();
  let lastContentId: string | undefined;
  let toastTimer: number | null = null;

  const toast = document.createElement('div');
  toast.className = 'vag-social-toast';
  toast.setAttribute('role', 'status');

  /** 注入隐藏样式、原生菜单项悬浮态与轻量状态提示样式。 */
  function ensureStyles(): void {
    if (document.getElementById(STYLE_ID)) return;
    const host = document.head ?? document.documentElement;
    if (!host) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      [${HIDDEN_ATTR}] { display: none !important; }
      [${NATIVE_MENU_ITEM_ATTR}] {
        cursor: pointer;
        user-select: none;
        white-space: nowrap;
      }
      [${NATIVE_MENU_ITEM_ATTR}]:hover,
      [${NATIVE_MENU_ITEM_ATTR}]:hover * {
        color: #ff6699 !important;
      }
      .vag-social-toast {
        position: fixed;
        right: 20px;
        bottom: 24px;
        z-index: 2147483647;
        max-width: 320px;
        padding: 8px 14px;
        border-radius: 8px;
        background: rgba(24, 25, 28, 0.92);
        color: #ffffff;
        font-size: 12px;
        line-height: 18px;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
        pointer-events: none;
      }
    `;
    host.appendChild(style);
  }

  function showToast(_text: string): void {
    // 抖音与小红书端点击标记后静默隐藏，不弹出右下角提示窗
  }

  /** 将当前开关与合并后的黑名单同步到主世界脚本，并安排一次 DOM 扫描。 */
  function publishRules(): void {
    const authors = sharedBlocklistEnabled ? [...new Set([...local, ...shared])] : [...local];
    document.dispatchEvent(new CustomEvent(SOCIAL_COMMENT_RULES_EVENT, {
      detail: JSON.stringify({
        enabled,
        authors,
      }),
    }));
    scheduleScan(true);
  }

  function isBlocked(authorId: string): boolean {
    return local.has(authorId) || (sharedBlocklistEnabled && shared.has(authorId));
  }

  function hasActiveBlockedAuthors(): boolean {
    return local.size > 0 || (sharedBlocklistEnabled && shared.size > 0);
  }

  function trimMetaMap(map: Map<string, SocialCommentMeta>): void {
    while (map.size > MAX_META_ENTRIES) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  }

  document.addEventListener(SOCIAL_COMMENT_INDEX_EVENT, (event) => {
    try {
      const detail = JSON.parse((event as CustomEvent<string>).detail) as { items?: SocialCommentMeta[] };
      if (!Array.isArray(detail.items)) return;
      for (const item of detail.items) {
        if (!item?.commentId || !item?.authorId) continue;
        metaByCommentId.set(item.commentId, item);
        metaByAuthorId.set(item.authorId, item);
        if (item.contentId) lastContentId = item.contentId;
      }
      trimMetaMap(metaByCommentId);
      trimMetaMap(metaByAuthorId);
      if (enabled && hasActiveBlockedAuthors()) scheduleScan();
    } catch (error) {
      console.warn('【VideoAIGuard】评论索引解析失败', error);
    }
  });

  function scheduleScan(immediate = false): void {
    if (immediate) {
      if (scanTimer !== null) {
        window.clearTimeout(scanTimer);
        scanTimer = null;
      }
      if (!scanFrame) scanFrame = requestAnimationFrame(scan);
      return;
    }
    if (scanTimer !== null || scanFrame) return;
    scanTimer = window.setTimeout(() => {
      scanTimer = null;
      if (!scanFrame) scanFrame = requestAnimationFrame(scan);
    }, SCAN_DEBOUNCE_MS);
  }

  /** 原生「举报评论」菜单出现时零延迟补入三分类屏蔽项。 */
  function scheduleNativeMenuSync(): void {
    if (!enabled || menuFrame) return;
    menuFrame = requestAnimationFrame(() => {
      menuFrame = 0;
      syncNativeMenus();
    });
  }

  /** 读取单条评论节点的作者 ID、评论 ID、昵称与正文兜底。 */
  function inspectRow(row: HTMLElement): {
    authorId?: string;
    commentId?: string;
    fallbackText?: string;
    fallbackNickname?: string;
  } {
    if (currentPlatform === 'xiaohongshu') {
      const commentId = row.id.startsWith('comment-') ? normalizeXhsId(row.id.slice('comment-'.length)) : undefined;
      const userNode = row.querySelector<HTMLElement>('[data-user-id]');
      const profileLink = row.querySelector<HTMLAnchorElement>('a[href*="/user/profile/"]');
      const authorId = normalizeXhsId(userNode?.getAttribute('data-user-id'))
        ?? extractXhsUserIdFromHref(profileLink?.getAttribute('href'))
        ?? (commentId ? metaByCommentId.get(commentId)?.authorId : undefined);
      const fallbackText = row.querySelector<HTMLElement>('.content .note-text')?.textContent?.trim();
      const fallbackNickname = profileLink?.textContent?.trim() || undefined;
      return { authorId, commentId, fallbackText, fallbackNickname };
    }

    // 抖音：依赖 data-e2e 与语义类名，不依赖混淆哈希类名
    const tooltipTrigger = row.querySelector<HTMLElement>('[data-e2e="video-comment-more"] [id^="tooltip_"]');
    const commentId = extractDouyinCommentIdFromTooltipId(tooltipTrigger?.id);
    const profileLink = row.querySelector<HTMLAnchorElement>('.comment-item-avatar a[href*="/user/"]')
      ?? row.querySelector<HTMLAnchorElement>('a[href*="/user/"]');
    const authorId = extractDouyinSecUidFromHref(profileLink?.getAttribute('href'))
      ?? (commentId ? metaByCommentId.get(commentId)?.authorId : undefined);
    const nameLink = row.querySelector<HTMLAnchorElement>('.comment-item-info-wrap a[href*="/user/"]') ?? profileLink;
    const fallbackNickname = nameLink?.textContent?.trim().slice(0, 64) || undefined;
    const fallbackText = extractDouyinFallbackText(row);
    return { authorId, commentId, fallbackText, fallbackNickname };
  }

  /** 从抖音原生「举报评论」菜单项定位所属评论节点与评论 ID（兼容内嵌与传送门）。 */
  function resolveDouyinCommentFromReportItem(reportItem: HTMLElement): {
    row: HTMLElement | null;
    triggerEl: HTMLElement | null;
    commentId?: string;
    authorId?: string;
  } {
    let triggerEl = reportItem.closest<HTMLElement>('[id^="tooltip_"]');
    let row = reportItem.closest<HTMLElement>('[data-e2e="comment-item"]');

    if (!row || !triggerEl) {
      const popupId = reportItem.closest<HTMLElement>('.semi-tooltip-wrapper')?.id;
      if (popupId) {
        const escaped = CSS.escape(popupId);
        const linked = document.querySelector<HTMLElement>(
          `[aria-describedby="${escaped}"], [data-popupid="${escaped}"]`,
        );
        if (linked) {
          triggerEl ??= linked;
          row ??= linked.closest<HTMLElement>('[data-e2e="comment-item"]');
        }
      }
    }

    const commentId = extractDouyinCommentIdFromTooltipId(triggerEl?.id)
      ?? (row ? inspectRow(row).commentId : undefined);
    const authorId = (row ? inspectRow(row).authorId : undefined)
      ?? (commentId ? metaByCommentId.get(commentId)?.authorId : undefined);
    return { row, triggerEl, commentId, authorId };
  }

  /** 从小红书原生「举报评论」菜单项定位所属评论节点（内嵌优先，传送门回退最近点击与位置匹配）。 */
  function resolveXhsCommentFromReportItem(reportItem: HTMLElement): {
    row: HTMLElement | null;
    commentId?: string;
    authorId?: string;
  } {
    let row = reportItem.closest<HTMLElement>('.comment-item');
    if (!row && lastInteractedXhsRow?.isConnected && Date.now() - lastInteractedXhsAt <= XHS_INTERACTION_TTL_MS) {
      row = lastInteractedXhsRow;
    }
    if (!row) {
      const wrapper = reportItem.closest<HTMLElement>(XHS_MENU_WRAPPER_SELECTOR) ?? reportItem;
      row = findNearestCommentRow(wrapper, '.comment-item');
    }
    if (!row) return { row: null };
    const { authorId, commentId } = inspectRow(row);
    return { row, commentId, authorId };
  }

  /** 构造与目标平台原生「举报评论」完全同样式的菜单项。 */
  function createNativeMenuItem(
    reportItem: HTMLElement,
    label: string,
    category: CommentBlockCategory,
    authorId: string,
  ): HTMLElement {
    const item = document.createElement('div');
    item.className = reportItem.className;
    copyVueScopeAttributes(reportItem, item);
    item.setAttribute(NATIVE_MENU_ITEM_ATTR, category);
    item.setAttribute('role', 'menuitem');
    item.dataset.authorId = authorId;

    const reportSpan = reportItem.querySelector('span');
    if (reportSpan) {
      const span = document.createElement('span');
      if (reportSpan.className) span.className = reportSpan.className;
      copyVueScopeAttributes(reportSpan, span);
      span.textContent = label;
      item.appendChild(span);
    } else {
      item.textContent = label;
    }
    return item;
  }

  /** 将三分类屏蔽项直接插入抖音或小红书原生「举报评论」按钮下方。 */
  function syncNativeMenus(): void {
    if (!enabled) return;
    ensureStyles();

    const reportItems = currentPlatform === 'douyin'
      ? Array.from(document.querySelectorAll<HTMLElement>(DOUYIN_REPORT_SELECTOR))
      : findXhsReportMenuItems();

    for (const reportItem of reportItems) {
      const container = reportItem.parentElement;
      if (!container) continue;

      const resolved = currentPlatform === 'douyin'
        ? resolveDouyinCommentFromReportItem(reportItem)
        : { ...resolveXhsCommentFromReportItem(reportItem), triggerEl: null as HTMLElement | null };
      const { row, triggerEl, commentId, authorId } = resolved;
      const existing = nativeMenus.get(reportItem);
      if (!row || !authorId || isBlocked(authorId)) {
        if (existing) {
          for (const item of existing) item.remove();
          nativeMenus.delete(reportItem);
        }
        continue;
      }

      if (existing && existing.length === COMMENT_MENU_ACTIONS.length
        && existing.every((item) => item.parentElement === container && item.dataset.authorId === authorId)) {
        continue;
      }
      if (existing) {
        for (const item of existing) item.remove();
        nativeMenus.delete(reportItem);
      }

      const created: HTMLElement[] = [];
      let anchor: HTMLElement = reportItem;
      for (const action of COMMENT_MENU_ACTIONS) {
        const item = createNativeMenuItem(reportItem, action.label, action.category, authorId);
        item.addEventListener('click', (event) => {
          if (!event.isTrusted) return;
          event.preventDefault();
          event.stopPropagation();
          triggerEl?.blur();
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          void submitBlock(row, authorId, commentId, action.category);
        });
        anchor.insertAdjacentElement('afterend', item);
        anchor = item;
        created.push(item);
      }
      nativeMenus.set(reportItem, created);
    }

    for (const [reportItem, items] of nativeMenus.entries()) {
      if (!reportItem.isConnected) {
        for (const item of items) item.remove();
        nativeMenus.delete(reportItem);
      }
    }
  }

  function clearAllUi(): void {
    for (const row of hiddenRows) row.removeAttribute(HIDDEN_ATTR);
    hiddenRows.clear();
    for (const items of nativeMenus.values()) {
      for (const item of items) item.remove();
    }
    nativeMenus.clear();
  }

  /** 扫描当前页面已渲染的评论节点，应用隐藏与原生菜单挂载。 */
  function scan(): void {
    scanFrame = 0;
    if (!enabled || !document.body) {
      clearAllUi();
      return;
    }
    ensureStyles();
    syncNativeMenus();

    // 黑名单为空且无已隐藏节点时直接返回，平时零评论行遍历开销。
    if (!hasActiveBlockedAuthors() && hiddenRows.size === 0) return;

    const rows = Array.from(document.querySelectorAll<HTMLElement>(rowSelector));
    for (const row of rows) {
      const { authorId } = inspectRow(row);
      const blocked = authorId !== undefined && isBlocked(authorId);
      if (blocked) {
        if (!row.hasAttribute(HIDDEN_ATTR)) row.setAttribute(HIDDEN_ATTR, '');
        hiddenRows.add(row);
      } else if (row.hasAttribute(HIDDEN_ATTR)) {
        row.removeAttribute(HIDDEN_ATTR);
        hiddenRows.delete(row);
      }
    }

    for (const row of hiddenRows) {
      if (!row.isConnected) hiddenRows.delete(row);
    }
  }

  /** 点击三分类后立即本机屏蔽并异步提交共享复核。 */
  async function submitBlock(
    row: HTMLElement,
    authorId: string,
    commentId: string | undefined,
    category: CommentBlockCategory,
  ): Promise<void> {
    if (!enabled || isBlocked(authorId)) return;
    const label = categoryShortLabel(category);

    // 1. 零延迟本机屏蔽，立即刷新页面与主世界规则
    local.add(authorId);
    publishRules();
    showToast(`已在本机屏蔽此作者（${label}）`);
    void chrome.storage.local.set({ [localPrefix + authorId]: true }).catch((error) => {
      console.warn('【VideoAIGuard】本地屏蔽保存失败', error);
    });

    // 2. 仅在用户主动同意社区复核上传（Opt-in）时异步上报，未开启时仅保存在本机
    if (!sharedBlocklistEnabled || !sharedUploadEnabled) return;
    const meta = (commentId ? metaByCommentId.get(commentId) : undefined) ?? metaByAuthorId.get(authorId);
    const { fallbackText, fallbackNickname } = inspectRow(row);
    const text = (meta?.text || fallbackText || '').trim();
    const contentId = meta?.contentId || resolveContentIdFromUrl(currentPlatform, lastContentId);
    if (!contentId || !text || text.length > 2000) {
      console.warn(`【VideoAIGuard】${currentPlatform} 评论缺少上报字段，已仅保存本机屏蔽`, {
        hasContentId: Boolean(contentId),
        textLength: text.length,
        hasMeta: Boolean(meta),
        commentId,
      });
      return;
    }

    const result = await CloudCacheService.reportSocialComment({
      platform: currentPlatform,
      contentId,
      commentId: meta?.commentId ?? commentId,
      rootCommentId: meta?.rootCommentId,
      authorId,
      rawUid: meta?.rawUid,
      text,
      nickname: meta?.nickname ?? fallbackNickname,
      sign: meta?.sign,
      follower: meta?.follower,
      hasPictures: meta?.hasPictures,
      isAuthor: meta?.isAuthor,
      category,
    });
    if (!enabled || !result) return;
    if (result.shared === true) {
      showToast(`已在本机屏蔽（${label}），并同步至共享名单。`);
    }
  }

  async function syncShared(force = false): Promise<void> {
    if (!enabled || !sharedBlocklistEnabled) return;
    if (!force && (sharedEndpointUnsupported || Date.now() - lastSharedSync < SHARED_SYNC_MS)) return;
    lastSharedSync = Date.now();
    try {
      const { authors, unsupported } = await CloudCacheService.fetchSocialCommentBlocklist(currentPlatform);
      sharedEndpointUnsupported = unsupported;
      if (authors && enabled && sharedBlocklistEnabled) {
        await chrome.storage.local.set({ [sharedKey]: authors });
      }
    } catch (error) {
      console.warn(`【VideoAIGuard】${currentPlatform} 共享评论名单同步失败`, error);
    }
  }

  /** 忽略本扩展自身注入节点引发的变动，并区分原生菜单弹出与评论列表更新。 */
  const isOwnNode = (node: Node): boolean => {
    if (!(node instanceof HTMLElement)) return false;
    return node.hasAttribute(NATIVE_MENU_ITEM_ATTR)
      || node.id === STYLE_ID
      || node.classList.contains('vag-social-toast');
  };

  const hasNativeMenuNode = (node: HTMLElement): boolean => {
    if (currentPlatform === 'douyin') {
      return node.matches(DOUYIN_REPORT_SELECTOR)
        || node.classList.contains('semi-portal')
        || Boolean(node.querySelector(DOUYIN_REPORT_SELECTOR));
    }
    if (node.matches(XHS_MENU_WRAPPER_SELECTOR) || node.matches(XHS_MENU_ITEM_SELECTOR)) {
      return true;
    }
    return Boolean(node.querySelector(XHS_MENU_WRAPPER_SELECTOR));
  };

  const observer = new MutationObserver((mutations) => {
    if (!enabled) return;
    let sawNativeMenu = false;
    let sawCommentChange = false;
    const hasBlockedAuthors = hasActiveBlockedAuthors();

    for (const mutation of mutations) {
      for (const node of Array.from(mutation.addedNodes)) {
        if (isOwnNode(node) || !(node instanceof HTMLElement)) continue;
        if (hasNativeMenuNode(node)) sawNativeMenu = true;
        if (hasBlockedAuthors && (node.matches(rowSelector) || Boolean(node.querySelector(rowSelector)))) {
          sawCommentChange = true;
        }
      }
    }

    if (sawNativeMenu) scheduleNativeMenuSync();
    if (sawCommentChange) scheduleScan();
  });

  void (async () => {
    const stored = await chrome.storage.local.get(null);
    const initialFlags = await loadFeatureFlags();
    enabled = isCommentBlockingEnabledForPlatform(initialFlags, currentPlatform);
    sharedBlocklistEnabled = initialFlags.enableSharedBlocklist;
    sharedUploadEnabled = initialFlags.enableSharedBlocklistUpload;
    local = new Set(
      Object.keys(stored)
        .filter(key => key.startsWith(localPrefix) && stored[key] === true)
        .map(key => key.slice(localPrefix.length)),
    );
    shared = new Set(Array.isArray(stored[sharedKey]) ? stored[sharedKey] : []);

    const platformFlagKey = currentPlatform === 'douyin'
      ? 'enableDouyinCommentBlocking'
      : 'enableXiaohongshuCommentBlocking';

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      let refresh = false;
      if (changes.enableExtension || changes.enableAiDetection || changes.enableAiCommentBlocking
        || changes[platformFlagKey] || changes.enableSharedBlocklist || changes.enableSharedBlocklistUpload) {
        void loadFeatureFlags().then((flags) => {
          const nextEnabled = isCommentBlockingEnabledForPlatform(flags, currentPlatform);
          const nextSharedEnabled = flags.enableSharedBlocklist;
          const changed = enabled !== nextEnabled || sharedBlocklistEnabled !== nextSharedEnabled;
          enabled = nextEnabled;
          sharedBlocklistEnabled = nextSharedEnabled;
          sharedUploadEnabled = flags.enableSharedBlocklistUpload;
          if (enabled && sharedBlocklistEnabled) void syncShared();
          if (changed) publishRules();
        });
      }
      if (changes.cloudCacheOrigins && enabled && sharedBlocklistEnabled) {
        sharedEndpointUnsupported = false;
        void syncShared(true);
      }
      if (changes[sharedKey]) {
        shared = new Set(Array.isArray(changes[sharedKey].newValue) ? changes[sharedKey].newValue : []);
        if (sharedBlocklistEnabled) refresh = true;
      }
      for (const [key, change] of Object.entries(changes)) {
        if (!key.startsWith(localPrefix)) continue;
        const authorId = key.slice(localPrefix.length);
        if (change.newValue === true) local.add(authorId);
        else local.delete(authorId);
        refresh = true;
      }
      if (refresh) publishRules();
    });

    const startObserving = () => {
      const root = document.documentElement ?? document;
      observer.observe(root, { childList: true, subtree: true });
      if (currentPlatform === 'douyin') {
        const onDouyinMoreInteract = (event: Event) => {
          if (!enabled) return;
          const target = event.target;
          if (target instanceof Element && target.closest('[data-e2e="video-comment-more"]')) {
            scheduleNativeMenuSync();
          }
        };
        document.addEventListener('pointerover', onDouyinMoreInteract, true);
        document.addEventListener('click', onDouyinMoreInteract, true);
      } else {
        // 记录用户在小红书评论行内的最近点击，兼容原生菜单经 Vue Teleport 挂到 body 时的归属定位。
        const onXhsCommentInteract = (event: Event) => {
          if (!enabled) return;
          const target = event.target;
          if (!(target instanceof Element)) return;
          const row = target.closest<HTMLElement>('.comment-item');
          if (row) {
            lastInteractedXhsRow = row;
            lastInteractedXhsAt = Date.now();
            scheduleNativeMenuSync();
          }
        };
        document.addEventListener('pointerdown', onXhsCommentInteract, true);
        document.addEventListener('click', onXhsCommentInteract, true);
      }
      scheduleScan();
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startObserving, { once: true });
    } else {
      startObserving();
    }

    window.addEventListener('popstate', () => scheduleScan());
    window.setInterval(() => {
      if (enabled && !document.hidden) void syncShared();
    }, SHARED_SYNC_MS);
    document.addEventListener('visibilitychange', () => {
      if (enabled && !document.hidden) void syncShared();
    });

    publishRules();
    if (enabled) void syncShared();
  })().catch((error) => console.warn(`【VideoAIGuard】${currentPlatform} 评论屏蔽初始化失败`, error));
}

/** 从抖音评论行 DOM 兜底提取评论正文（排除头像、作者名栏、菜单与底部操作区）。 */
function extractDouyinFallbackText(row: HTMLElement): string | undefined {
  const direct = row.querySelector<HTMLElement>('[data-e2e="comment-text"], .comment-item-content');
  if (direct?.textContent?.trim()) return direct.textContent.trim().slice(0, 2000);

  const infoWrap = row.querySelector<HTMLElement>('.comment-item-info-wrap');
  const nextSibling = infoWrap?.nextElementSibling as HTMLElement | null;
  if (nextSibling && !nextSibling.querySelector('[data-e2e="video-comment-more"]')) {
    const candidate = nextSibling.textContent?.replace(/\s+/g, ' ').trim();
    if (candidate) return candidate.slice(0, 2000);
  }

  const clone = row.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(
    '.comment-item-avatar, .comment-item-info-wrap, [data-e2e="video-comment-more"], .semi-portal, .comment-item-stats-container, button',
  ).forEach((node) => node.remove());
  const text = clone.textContent?.replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 2000) : undefined;
}

/** 在无法从内存索引获取内容 ID 时，依次从 URL、激活视频 DOM 与最近评论索引兜底提取作品 ID。 */
function resolveContentIdFromUrl(
  currentPlatform: SocialPlatform,
  fallbackContentId?: string,
): string | undefined {
  if (currentPlatform === 'xiaohongshu') {
    const match = location.pathname.match(/^\/(?:explore|discovery\/item)\/([^/?#]+)/);
    return (match ? normalizeXhsId(match[1]) : undefined) ?? fallbackContentId;
  }
  const videoMatch = location.pathname.match(/^\/(?:video|note)\/(\d+)/);
  if (videoMatch) return videoMatch[1];
  const modalId = new URLSearchParams(location.search).get('modal_id');
  if (modalId && /^\d+$/.test(modalId)) return modalId;

  const activeVideo = document.querySelector<HTMLElement>('[data-e2e="feed-active-video"]');
  const vidAttr = activeVideo?.getAttribute('data-e2e-vid');
  if (vidAttr && /^\d+$/.test(vidAttr)) return vidAttr;
  const activeLink = activeVideo?.querySelector<HTMLAnchorElement>('a[href*="/video/"], a[href*="/note/"]');
  const linkMatch = activeLink?.getAttribute('href')?.match(/\/(?:video|note)\/(\d+)/);
  if (linkMatch) return linkMatch[1];

  return fallbackContentId;
}
