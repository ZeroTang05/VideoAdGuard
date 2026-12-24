/**
 * 三平台（B 站 / 抖音 / 小红书）用户个人主页举报菜单控制器。
 * 受 AI 评论屏蔽总开关（enableAiCommentBlocking）驱动：
 * - 平时不在主页注入常驻按钮，只在用户打开右上角原生「举报 / 拉黑」下拉菜单时，
 *   将「标记 AI 账号」「标记广告号」「标记诈骗引流」直接插入原生「举报」项下方；
 * - 点击后零延迟写入本机对应平台屏蔽存储，并采集主页昵称、简介、粉丝数（及 B 站 LV 等级）与近期作品标题，
 *   异步上报后端 /api/ai-comment-blocklist/profile 执行平台专属画像复核。
 */
import './utils/logger';
import { CloudCacheService } from './services/cloud-cache';
import type { CommentBlockCategory, CommentWhitelistReason } from './utils/comment-replies';
import { type FeatureFlags, isCommentBlockingEnabledForPlatform, loadFeatureFlags } from './utils/feature-flags';
import {
  ProfilePlatform,
  SOCIAL_PROFILE_EVENT,
  SocialProfileSnapshot,
  extractNicknameFromTitle,
  parseBilibiliLevelText,
  parseCompactCount,
  parseProfileUrl,
} from './utils/profile-report';

const PROFILE_MENU_ACTIONS: ReadonlyArray<{ category: CommentBlockCategory; label: string; shortLabel: string }> = [
  { category: 'ai', label: '标记 AI 账号', shortLabel: 'AI 账号' },
  { category: 'ad', label: '标记广告账号', shortLabel: '广告账号' },
  { category: 'scam', label: '标记诈骗引流', shortLabel: '诈骗引流' },
];

const PROFILE_MENU_ITEM_ATTR = 'data-vag-profile-menu-item';
const PROFILE_MENU_HOST_ATTR = 'data-vag-profile-menu-host';
const STYLE_ID = 'vag-profile-controls-style';
const MAX_WORKS = 6;
const MAX_WORK_LEN = 120;

const REPORT_LABELS = new Set(['举报', '举报用户', '举报账号', '个人信息举报']);
const SIBLING_HINTS = new Set(['加入黑名单', '移除黑名单', '已悄悄关注', '拉黑', '取消拉黑', '分享', '分享主页', '复制链接']);

function categoryShortLabel(category: CommentBlockCategory): string {
  return PROFILE_MENU_ACTIONS.find(item => item.category === category)?.shortLabel ?? 'AI 账号';
}

function bilibiliWhitelistNotice(reason: CommentWhitelistReason): string {
  if (reason === 'level_6') return '该账号为 LV6 满级用户，受共享白名单保护，未加入共享名单。';
  if (reason === 'high_followers') return '该账号粉丝数超过 100，受共享白名单保护，未加入共享名单。';
  return '该账号受共享白名单保护，未加入共享名单。';
}

function localBlockKey(platform: ProfilePlatform, authorId: string): string {
  return platform === 'bilibili'
    ? `aiCommentBlocked:${authorId}`
    : `socialCommentBlocked:${platform}:${authorId}`;
}

/** 复制 Vue scoped CSS 的 data-v-* 属性，使注入项继承原生下拉菜单样式。 */
function copyVueScopeAttributes(source: Element | null, target: Element): void {
  if (!source) return;
  for (const attr of Array.from(source.attributes)) {
    if (attr.name.startsWith('data-v-')) {
      target.setAttribute(attr.name, attr.value);
    }
  }
}

/** 去重并截断主页近期作品/动态标题列表。 */
function collectUniqueTexts(elements: ArrayLike<Element>, limit = MAX_WORKS): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const el of Array.from(elements)) {
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, MAX_WORK_LEN);
    if (!text || text.length < 2 || seen.has(text)) continue;
    seen.add(text);
    result.push(text);
    if (result.length >= limit) break;
  }
  return result;
}

/** 采集当前个人主页的账号画像信息（无评论正文）。 */
function collectProfileSnapshot(
  platform: ProfilePlatform,
  authorId: string,
  cachedSocial: Map<string, SocialProfileSnapshot>,
): {
  nickname: string;
  sign: string;
  level?: number;
  follower?: number;
  recentWorks: string[];
} {
  if (platform === 'bilibili') {
    const nameEl = document.querySelector('.nickname, .upinfo-detail__top .nickname, #h-name, .h-name');
    const signEl = document.querySelector('.pure-text, .upinfo-detail__bottom .sign, .h-sign, [class*="sign-text"]');
    const levelEl = document.querySelector('[class*="level-icon"], .h-level, [class*="lv"]');
    const fansEl = document.querySelector('a[href*="/fans/fans"] .nav-statistics__item-num, a[href*="/fans/fans"] .n-data-v, .n-gz .n-data-v');
    const workEls = document.querySelectorAll('.bili-video-card__title, .small-item .title, .bili-dyn-content__orig__desc, .opus-text-rich-content');

    const nickname = (nameEl?.textContent || '').trim().slice(0, 80) || extractNicknameFromTitle('bilibili', document.title);
    const sign = (signEl?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const level = parseBilibiliLevelText(levelEl?.getAttribute('lvl') || levelEl?.className || levelEl?.textContent);
    const follower = parseCompactCount(fansEl?.textContent);
    const recentWorks = collectUniqueTexts(workEls);
    return { nickname, sign, level, follower, recentWorks };
  }

  if (platform === 'douyin') {
    const cached = cachedSocial.get(`douyin:${authorId}`);
    const infoRoot = document.querySelector('[data-e2e="user-info"]') ?? document;
    const nameEl = infoRoot.querySelector('h1, [data-e2e="user-info-nickname"]');
    const fansEl = document.querySelector('[data-e2e="user-info-fans"]');
    const signCandidates = Array.from(infoRoot.querySelectorAll('p, span, div'))
      .filter((el) => {
        if (el.children.length > 0) return false;
        const text = (el.textContent || '').trim();
        return text.length >= 4 && text.length <= 260
          && !/^抖音号[:：]/.test(text)
          && !/^IP属地[:：]/.test(text)
          && !/^(关注|粉丝|获赞|作品|喜欢|私信|举报|拉黑)/.test(text);
      });
    const workEls = document.querySelectorAll('[data-e2e="user-post-list"] p, [data-e2e="user-post-list"] a[title], [data-e2e="user-post-list"] img[alt]');
    const workTexts: string[] = [];
    for (const el of Array.from(workEls)) {
      const candidate = (el.getAttribute('title') || el.getAttribute('alt') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, MAX_WORK_LEN);
      if (candidate.length >= 2 && !workTexts.includes(candidate)) {
        workTexts.push(candidate);
        if (workTexts.length >= MAX_WORKS) break;
      }
    }

    const nickname = cached?.nickname
      || (nameEl?.textContent || '').trim().slice(0, 80)
      || extractNicknameFromTitle('douyin', document.title);
    const domSign = signCandidates.map((el) => (el.textContent || '').trim()).find((text) => text !== nickname) || '';
    const sign = (cached?.sign ?? domSign).trim().slice(0, 300);
    const follower = cached?.follower ?? parseCompactCount(fansEl?.textContent);
    return { nickname, sign, follower, recentWorks: workTexts };
  }

  // 小红书个人主页
  const nameEl = document.querySelector('.user-name, .info-part .user-nickname, h1');
  const descEl = document.querySelector('.user-desc');
  const tagEls = document.querySelectorAll('.user-tags .tag-item, .user-tags .tag');
  const interactionItems = Array.from(document.querySelectorAll('.user-interactions > div, .data-info .interactions > div'));
  const fansContainer = interactionItems.find((el) => (el.textContent || '').includes('粉丝'));
  const workEls = document.querySelectorAll('.feeds-container .title, .note-item .title, section.note-item .footer span');

  const nickname = (nameEl?.textContent || '').trim().slice(0, 80) || extractNicknameFromTitle('xiaohongshu', document.title);
  const descText = (descEl?.textContent || '').replace(/\s+/g, ' ').trim();
  const tagsText = collectUniqueTexts(tagEls, 5).join(' / ');
  const sign = [descText, tagsText].filter(Boolean).join(' | ').slice(0, 300);
  const follower = parseCompactCount(fansContainer?.querySelector('.count')?.textContent || fansContainer?.textContent);
  const recentWorks = collectUniqueTexts(workEls);
  return { nickname, sign, follower, recentWorks };
}

/** 识别三个平台个人主页右上角弹出菜单中的原生「举报」菜单项（绝不误匹配评论区菜单）。 */
function findProfileReportMenuItems(platform: ProfilePlatform): HTMLElement[] {
  const matched: HTMLElement[] = [];

  const hasSiblingHint = (container: Element | null): boolean => {
    if (!container) return false;
    for (const child of Array.from(container.children)) {
      if (!(child instanceof HTMLElement) || child.hasAttribute(PROFILE_MENU_ITEM_ATTR)) continue;
      const text = (child.textContent || '').trim();
      if (SIBLING_HINTS.has(text)) return true;
    }
    return false;
  };

  if (platform === 'bilibili') {
    const candidates = document.querySelectorAll<HTMLElement>(
      '.menu-popover__panel > .menu-popover__panel-item, .be-dropdown-menu > .be-dropdown-item',
    );
    for (const item of Array.from(candidates)) {
      if (item.hasAttribute(PROFILE_MENU_ITEM_ATTR)) continue;
      const text = (item.textContent || '').trim();
      if (!REPORT_LABELS.has(text)) continue;
      if (hasSiblingHint(item.parentElement)) matched.push(item);
    }
    return matched;
  }

  if (platform === 'douyin') {
    const candidates = document.querySelectorAll<HTMLElement>(
      '.semi-tooltip-content > *, .semi-popover-content > *, .semi-dropdown-menu > *, [role="menu"] > *, [role="menuitem"], [data-e2e*="report"]',
    );
    for (const item of Array.from(candidates)) {
      if (item.hasAttribute(PROFILE_MENU_ITEM_ATTR)) continue;
      if (item.matches('[data-e2e="video-comment-more-report"]') || item.closest('[data-e2e="comment-item"]')) continue;
      const text = (item.textContent || '').trim();
      if (!REPORT_LABELS.has(text)) continue;
      if (hasSiblingHint(item.parentElement) || item.matches('[data-e2e*="report"]')) {
        // 避免同时选中父子节点重复注入
        if (matched.some((existing) => existing.contains(item) || item.contains(existing))) continue;
        matched.push(item);
      }
    }
    return matched;
  }

  // 小红书个人主页：优先精准定位右上角更多菜单 .info-right-area-more-container .menu-wrapper > .menu-item
  const xhsProfileDirect = document.querySelectorAll<HTMLElement>(
    '.info-right-area-more-container .menu-wrapper > .menu-item',
  );
  for (const item of Array.from(xhsProfileDirect)) {
    if (item.hasAttribute(PROFILE_MENU_ITEM_ATTR)) continue;
    const text = (item.textContent || '').trim();
    if (!text || REPORT_LABELS.has(text) || text.includes('举报')) {
      matched.push(item);
    }
  }
  if (matched.length > 0) return matched;

  // 兜底匹配小红书其他版本个人主页下拉菜单
  const candidates = document.querySelectorAll<HTMLElement>(
    '.menu-wrapper > .menu-item, .dropdown-items > *, [class*="menu"] > *, [role="menu"] > *, [role="menuitem"]',
  );
  for (const item of Array.from(candidates)) {
    if (item.hasAttribute(PROFILE_MENU_ITEM_ATTR)) continue;
    if (item.closest('.comment-item')) continue;
    const text = (item.textContent || '').trim();
    if (!REPORT_LABELS.has(text)) continue;
    if (hasSiblingHint(item.parentElement) || item.closest('.info-right-area-more-container')) {
      if (!matched.some((existing) => existing.contains(item) || item.contains(existing))) {
        matched.push(item);
      }
    }
  }
  return matched;
}

function initProfileControls(): void {
  let featureFlags: FeatureFlags | null = null;
  let menuFrame = 0;
  let toastTimer: number | null = null;
  let submitting = false;
  const injectedMenus = new Map<HTMLElement, HTMLElement[]>();
  const cachedSocialProfiles = new Map<string, SocialProfileSnapshot>();

  function isEnabledForCurrentPage(): boolean {
    if (!featureFlags) return false;
    const target = parseProfileUrl(location.href);
    return Boolean(target && isCommentBlockingEnabledForPlatform(featureFlags, target.platform));
  }

  const toast = document.createElement('div');
  toast.className = 'vag-profile-toast';
  toast.setAttribute('role', 'status');

  function ensureStyles(): void {
    if (document.getElementById(STYLE_ID)) return;
    const host = document.head ?? document.documentElement;
    if (!host) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      [${PROFILE_MENU_HOST_ATTR}="auto"] {
        height: auto !important;
      }
      [${PROFILE_MENU_HOST_ATTR}="column"] {
        height: auto !important;
        display: flex !important;
        flex-direction: column !important;
        align-items: stretch !important;
      }
      [${PROFILE_MENU_ITEM_ATTR}] {
        cursor: pointer;
        user-select: none;
        white-space: nowrap;
        flex-shrink: 0;
      }
      [${PROFILE_MENU_ITEM_ATTR}]:hover,
      [${PROFILE_MENU_ITEM_ATTR}]:hover * {
        color: #ff6699 !important;
      }
      .vag-profile-toast {
        position: fixed;
        right: 20px;
        bottom: 24px;
        z-index: 2147483647;
        max-width: 340px;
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

  function showToast(text: string): void {
    if (location.hostname.endsWith('douyin.com') || location.hostname.endsWith('xiaohongshu.com')) return;
    ensureStyles();
    if (!document.body) return;
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    toast.textContent = text;
    if (!toast.isConnected) document.body.appendChild(toast);
    toastTimer = window.setTimeout(() => {
      toast.remove();
      toastTimer = null;
    }, 3000);
  }

  function clearAllInjected(): void {
    for (const items of injectedMenus.values()) {
      for (const item of items) item.remove();
    }
    injectedMenus.clear();
  }

  function createMenuItem(reportItem: HTMLElement, label: string, category: CommentBlockCategory, authorId: string): HTMLElement {
    const tag = reportItem.tagName.toLowerCase() === 'li' ? 'li' : 'div';
    const item = document.createElement(tag);
    item.className = reportItem.className;
    copyVueScopeAttributes(reportItem, item);
    item.setAttribute(PROFILE_MENU_ITEM_ATTR, category);
    item.setAttribute('role', 'menuitem');
    item.dataset.authorId = authorId;

    const textSpan = Array.from(reportItem.querySelectorAll('span')).find(
      (el) => (el.textContent || '').trim().length > 0 && el.children.length === 0,
    );
    if (textSpan) {
      const span = document.createElement('span');
      if (textSpan.className) span.className = textSpan.className;
      copyVueScopeAttributes(textSpan, span);
      span.textContent = label;
      item.appendChild(span);
    } else {
      item.textContent = label;
    }
    return item;
  }

  async function submitProfileBlock(
    platform: ProfilePlatform,
    authorId: string,
    category: CommentBlockCategory,
  ): Promise<void> {
    if (!featureFlags || !isCommentBlockingEnabledForPlatform(featureFlags, platform) || submitting) return;
    submitting = true;
    const label = categoryShortLabel(category);
    try {
      // 1. 零延迟本机屏蔽，与对应平台评论区共享同一个本地存储键
      await chrome.storage.local.set({ [localBlockKey(platform, authorId)]: true });
      if (!featureFlags.enableSharedBlocklist || !featureFlags.enableSharedBlocklistUpload) {
        showToast(`已在本机屏蔽此账号（${label}）。当前未开启社区复核上传，仅保存于本机。`);
        return;
      }
      showToast(`已在本机屏蔽此账号（${label}），正在异步复核共享名单…`);

      // 2. 采集当前个人主页画像信息（昵称、简介、粉丝数、近期作品及 B 站 LV 等级）
      const snapshot = collectProfileSnapshot(platform, authorId, cachedSocialProfiles);
      const result = await CloudCacheService.reportProfile({
        platform,
        authorId,
        category,
        nickname: snapshot.nickname,
        sign: snapshot.sign,
        level: snapshot.level,
        follower: snapshot.follower,
        recentWorks: snapshot.recentWorks,
      });
      if (!isEnabledForCurrentPage() || !result) return;
      if (result.reason === 'whitelisted' && result.whitelistReason && platform === 'bilibili') {
        showToast(`已在本机屏蔽（${label}）。${bilibiliWhitelistNotice(result.whitelistReason)}`);
      } else if (result.reason === 'bili_official') {
        showToast(`已在本机屏蔽（${label}），命中 B 站官方 AI 标记并加入共享名单。`);
      } else if (result.shared === true) {
        showToast(`已在本机屏蔽（${label}），并加入共享名单。`);
      } else if (result.shared === false) {
        showToast(`已在本机屏蔽（${label}）。当前主页信息未达到单人直接共享标准，已记录举报。`);
      }
    } catch (error) {
      console.warn('【VideoAIGuard】个人主页举报失败', error);
      showToast(`已在本机屏蔽（${label}）。暂时无法完成共享复核。`);
    } finally {
      submitting = false;
    }
  }

  function syncProfileMenus(): void {
    menuFrame = 0;
    if (!isEnabledForCurrentPage() || !document.body) {
      clearAllInjected();
      return;
    }

    const target = parseProfileUrl(location.href);
    if (!target) {
      clearAllInjected();
      return;
    }

    ensureStyles();
    const reportItems = findProfileReportMenuItems(target.platform);
    for (const reportItem of reportItems) {
      // 抖音等平台的「举报」可能被包在单行 flex/固定高 wrapper 里，自动定位到真正的纵向菜单项层级并解除裁切
      let insertAnchor: HTMLElement = reportItem;
      const parent = reportItem.parentElement;
      if (!parent) continue;
      if (target.platform === 'douyin') {
        const parentStyle = window.getComputedStyle(parent);
        const parentNativeChildren = Array.from(parent.children).filter(
          (el) => !(el instanceof HTMLElement && el.hasAttribute(PROFILE_MENU_ITEM_ATTR)),
        );
        if (parentNativeChildren.length === 1 && parent.parentElement && !parent.matches('.semi-tooltip-content, .semi-popover-content, .semi-dropdown-menu, [role="menu"]')) {
          insertAnchor = parent;
        } else if (parentStyle.display.includes('flex') && parentStyle.flexDirection === 'row') {
          parent.setAttribute(PROFILE_MENU_HOST_ATTR, 'column');
        }
      }
      const container = insertAnchor.parentElement;
      if (!container) continue;

      let preserveItemHeight: number | null = null;
      if (target.platform === 'douyin') {
        if (!container.hasAttribute(PROFILE_MENU_HOST_ATTR)) {
          const containerStyle = window.getComputedStyle(container);
          container.setAttribute(
            PROFILE_MENU_HOST_ATTR,
            containerStyle.display.includes('flex') && containerStyle.flexDirection === 'row' ? 'column' : 'auto',
          );
        }
        const outerPopup = container.closest<HTMLElement>('.semi-tooltip-content, .semi-popover-content');
        if (outerPopup && outerPopup !== container) {
          outerPopup.setAttribute(PROFILE_MENU_HOST_ATTR, 'auto');
        }
      } else if (target.platform === 'xiaohongshu') {
        // 先在未改动容器高度前量取原生项渲染高度，避免解除固定高度后 height: 100% 塌陷
        const recorded = Number(reportItem.dataset.vagNativeHeight || 0);
        const rawHeight = recorded > 0 ? recorded : Math.round(reportItem.getBoundingClientRect().height);
        if (rawHeight === 0) continue;
        if (!recorded && rawHeight >= 28 && rawHeight <= 72) {
          reportItem.dataset.vagNativeHeight = String(rawHeight);
        }

        // 只放开 .menu-wrapper 与 .dropdown-items 的 height，完整保留原生圆角、阴影、overflow 与显隐控制
        container.setAttribute(PROFILE_MENU_HOST_ATTR, 'auto');
        const dropdownItems = container.closest<HTMLElement>('.dropdown-items');
        if (dropdownItems && dropdownItems !== container) {
          dropdownItems.setAttribute(PROFILE_MENU_HOST_ATTR, 'auto');
        }

        const nativeHeight = Number(reportItem.dataset.vagNativeHeight || 0);
        if (nativeHeight >= 28) {
          const afterHeight = Math.round(reportItem.getBoundingClientRect().height);
          if (afterHeight < nativeHeight - 2 || reportItem.style.minHeight) {
            reportItem.style.minHeight = `${nativeHeight}px`;
            preserveItemHeight = nativeHeight;
          }
        }
      }

      const existing = injectedMenus.get(reportItem);
      if (existing && existing.length === PROFILE_MENU_ACTIONS.length
        && existing.every((item) => item.parentElement === container && item.dataset.authorId === target.authorId)) {
        if (preserveItemHeight !== null) {
          for (const item of existing) item.style.minHeight = `${preserveItemHeight}px`;
        }
        continue;
      }
      if (existing) {
        for (const item of existing) item.remove();
        injectedMenus.delete(reportItem);
      }

      const created: HTMLElement[] = [];
      let anchor: HTMLElement = insertAnchor;
      for (const action of PROFILE_MENU_ACTIONS) {
        const item = createMenuItem(reportItem, action.label, action.category, target.authorId);
        if (preserveItemHeight !== null) {
          item.style.minHeight = `${preserveItemHeight}px`;
        }
        item.addEventListener('click', (event) => {
          if (!event.isTrusted) return;
          event.preventDefault();
          event.stopPropagation();
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          void submitProfileBlock(target.platform, target.authorId, action.category);
        });
        anchor.insertAdjacentElement('afterend', item);
        anchor = item;
        created.push(item);
      }
      injectedMenus.set(reportItem, created);
    }

    for (const [reportItem, items] of injectedMenus.entries()) {
      if (!reportItem.isConnected) {
        for (const item of items) item.remove();
        injectedMenus.delete(reportItem);
      }
    }
  }

  function scheduleMenuSync(): void {
    if (!isEnabledForCurrentPage() || menuFrame) return;
    menuFrame = requestAnimationFrame(syncProfileMenus);
  }

  // 接收主世界脚本从抖音主页接口提取的精确画像快照
  document.addEventListener(SOCIAL_PROFILE_EVENT, (event) => {
    try {
      const snapshot = JSON.parse((event as CustomEvent<string>).detail) as SocialProfileSnapshot;
      if (snapshot?.platform && snapshot?.authorId) {
        cachedSocialProfiles.set(`${snapshot.platform}:${snapshot.authorId}`, snapshot);
      }
    } catch {
      // 忽略无效事件
    }
  });

  const isOwnNode = (node: Node): boolean => {
    if (!(node instanceof HTMLElement)) return false;
    return node.hasAttribute(PROFILE_MENU_ITEM_ATTR)
      || node.id === STYLE_ID
      || node.classList.contains('vag-profile-toast');
  };

  const observer = new MutationObserver((mutations) => {
    if (!isEnabledForCurrentPage()) return;
    for (const mutation of mutations) {
      if (mutation.type === 'attributes') {
        const targetEl = mutation.target;
        if (targetEl instanceof HTMLElement
          && (targetEl.matches('.dropdown-items, .info-right-area-more-container')
            || targetEl.classList.contains('semi-tooltip-wrapper')
            || targetEl.classList.contains('semi-popover'))) {
          scheduleMenuSync();
          return;
        }
        continue;
      }
      for (const node of Array.from(mutation.addedNodes)) {
        if (isOwnNode(node) || !(node instanceof HTMLElement)) continue;
        if (node.matches('.info-right-area-more-container, .dropdown-items, .menu-wrapper, .semi-portal')
          || node.querySelector('.info-right-area-more-container, .menu-wrapper')) {
          scheduleMenuSync();
          return;
        }
        const text = node.textContent || '';
        if (text.includes('举报') || text.includes('黑名单') || text.includes('拉黑')) {
          scheduleMenuSync();
          return;
        }
      }
    }
  });

  void (async () => {
    featureFlags = await loadFeatureFlags();
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.enableExtension || changes.enableAiDetection || changes.enableAiCommentBlocking
        || changes.enableBilibiliCommentBlocking || changes.enableDouyinCommentBlocking
        || changes.enableXiaohongshuCommentBlocking || changes.enableSharedBlocklist
        || changes.enableSharedBlocklistUpload) {
        void loadFeatureFlags().then((flags) => {
          featureFlags = flags;
          if (!isEnabledForCurrentPage()) clearAllInjected();
          else scheduleMenuSync();
        });
      }
    });

    const startObserving = () => {
      const root = document.documentElement ?? document;
      observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
      const onInteract = () => {
        if (isEnabledForCurrentPage()) scheduleMenuSync();
      };
      document.addEventListener('pointerover', onInteract, true);
      document.addEventListener('click', onInteract, true);
      scheduleMenuSync();
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startObserving, { once: true });
    } else {
      startObserving();
    }
    window.addEventListener('popstate', scheduleMenuSync);
  })().catch((error) => console.warn('【VideoAIGuard】个人主页举报初始化失败', error));
}

initProfileControls();
