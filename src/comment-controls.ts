/** 在 B 站原生评论菜单中按分类（AI 评论 / 广告号 / 诈骗引流）即时本机屏蔽，并异步提交后端复核共享名单。 */
import { BilibiliService } from './services/bilibili';
import { CloudCacheService } from './services/cloud-cache';
import {
  COMMENT_IDENTITY_EVENT, COMMENT_IDENTITY_REQUEST, COMMENT_INDEX_EVENT, COMMENT_MENU_CLOSE_EVENT, COMMENT_RULES_EVENT,
  CommentBlockCategory, CommentIdentity, CommentWhitelistReason, commentId, commentLevel,
} from './utils/comment-replies';
import { isCommentBlockingEnabledForPlatform, loadFeatureFlags } from './utils/feature-flags';
import {
  OFFICIAL_SCAN_STORAGE_KEY,
  OfficialAiScanner,
  type OfficialScanStoreState,
} from './utils/official-ai-scanner';
import { isPageHydrated, whenPageHydrated } from './utils/page-hydration';

const COMMENT_MENU_ACTIONS: ReadonlyArray<{ category: CommentBlockCategory; label: string; shortLabel: string }> = [
  { category: 'ai', label: '标记 AI 评论', shortLabel: 'AI 评论' },
  { category: 'ad', label: '标记广告号', shortLabel: '广告号' },
  { category: 'scam', label: '标记诈骗引流', shortLabel: '诈骗引流' },
];

function categoryShortLabel(category: CommentBlockCategory): string {
  return COMMENT_MENU_ACTIONS.find(item => item.category === category)?.shortLabel ?? 'AI 评论';
}

function whitelistNotice(reason: CommentWhitelistReason): string {
  if (reason === 'video_owner') return '该账号为当前视频 UP 主，受共享白名单保护，未加入共享名单。';
  if (reason === 'level_6') return '该账号为 LV6 满级用户，受共享白名单保护，未加入共享名单。';
  return '该账号粉丝数超过 100，受共享白名单保护，未加入共享名单。';
}

const LOCAL_PREFIX = 'aiCommentBlocked:';
const SHARED_KEY = 'aiCommentReviewedSharedUids';
const SHARED_SYNC_MS = 120_000;
const HIDDEN = 'data-vag-ai-comment-hidden';
const MENU_ITEM_ATTR = 'data-vag-comment-menu-item';
const NATIVE_ROW = 'bili-comment-renderer,bili-comment-reply-renderer';
const ROW = `${NATIVE_ROW},.root-reply-container,.sub-reply-item,.bb-comment .list-item,.bb-comment .reply-item`;
const MENU_BUTTON_STYLE = 'display:block;width:100%;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:inherit;cursor:inherit;';

let enabled = false;
let sharedBlocklistEnabled = true;
let sharedUploadEnabled = false;
let officialScanEnabled = false;
let scanFrame = 0;
let videoPath = location.pathname;
let commentArea: HTMLElement | null = null;
let local = new Set<string>();
let shared = new Set<string>();

function isBlockedUid(uid: string): boolean {
  return local.has(uid) || (sharedBlocklistEnabled && shared.has(uid));
}
let lastSharedSync = 0;
const authors = new Map<string, Map<string, string>>();
const upperMids = new Map<string, string>();
const menuItems = new Map<HTMLElement, HTMLLIElement[]>();
const resolvingAuthors = new WeakSet<HTMLElement>();
const hidden = new Set<HTMLElement>();
const styled = new WeakSet<Document | ShadowRoot>();
const menuStyled = new WeakSet<ShadowRoot>();
const observed = new Set<ShadowRoot>();
const observer = new MutationObserver(scheduleScan);
const pageObserver = new MutationObserver(() => {
  if (location.pathname !== videoPath || findCommentArea() !== commentArea) scheduleScan();
});
const status = document.createElement('div');
status.style.cssText = 'color:var(--text2,#61666d);font-size:12px;';
status.setAttribute('role', 'status');

/** 低频巡检评论区低等级账号的 B 站官方 AI 标识，由总开关、B 站分开关与官方巡检开关共同驱动。 */
const officialScanner = new OfficialAiScanner({
  checkAccount: (uid) => BilibiliService.checkOfficialAiAccount(uid),
  isBlocked: (uid) => isBlockedUid(uid),
  isPageVisible: () => !document.hidden,
  loadState: async () => {
    const data = await chrome.storage.local.get(OFFICIAL_SCAN_STORAGE_KEY);
    return (data[OFFICIAL_SCAN_STORAGE_KEY] ?? { entries: {}, cooldownUntil: 0 }) as OfficialScanStoreState;
  },
  saveState: async (state) => {
    await chrome.storage.local.set({ [OFFICIAL_SCAN_STORAGE_KEY]: state });
  },
  onDetected: (uid) => {
    if (!enabled || isBlockedUid(uid)) return;
    local.add(uid);
    publishRules();
    void chrome.storage.local.set({ [LOCAL_PREFIX + uid]: true }).catch(error => {
      console.warn('【VideoAIGuard】官方 AI 账号本地屏蔽保存失败', error);
    });
    if (sharedBlocklistEnabled && sharedUploadEnabled) {
      void CloudCacheService.reportOfficialAiAccount(uid).catch(error => {
        console.warn('【VideoAIGuard】官方 AI 账号上报共享失败', error);
      });
    }
  },
});

/** 同步页面脚本所需的名单和开关，云端请求始终从扩展环境发出。 */
function publishRules(): void {
  const uids = sharedBlocklistEnabled ? [...new Set([...local, ...shared])] : [...local];
  document.dispatchEvent(new CustomEvent(COMMENT_RULES_EVENT, {
    detail: JSON.stringify({ enabled, uids }),
  }));
  scheduleScan();
}

function setStatus(text: string): void {
  status.textContent = text;
  if (!text) {
    status.remove();
    return;
  }
  if (commentArea && !status.isConnected) commentArea.prepend(status);
}

function updateRoute(): void {
  if (location.pathname === videoPath) return;
  videoPath = location.pathname;
  authors.clear();
  upperMids.clear();
  officialScanner.resetPage();
  setStatus('');
}

function findCommentArea(): HTMLElement | null {
  if (!enabled || !location.pathname.startsWith('/video/')) return null;
  return document.getElementById('commentapp') ?? document.getElementById('comment');
}

document.addEventListener(COMMENT_INDEX_EVENT, event => {
  if (!enabled) return;
  updateRoute();
  const { aid, authors: entries, levels, upperMid } = JSON.parse((event as CustomEvent<string>).detail) as {
    aid: string; authors: Array<[string, string]>; levels?: Array<[string, number]>; upperMid?: string;
  };
  if (!commentId(aid) || !Array.isArray(entries)) return;
  const normalizedUpperMid = commentId(upperMid);
  if (normalizedUpperMid) upperMids.set(aid, normalizedUpperMid);
  let index = authors.get(aid);
  if (!index) authors.set(aid, index = new Map());
  for (const [replyId, uid] of entries) {
    if (commentId(replyId) && commentId(uid)) index.set(replyId, uid);
  }
  if (Array.isArray(levels)) {
    for (const [uid, level] of levels) {
      const normalizedUid = commentId(uid);
      const normalizedLevel = commentLevel(level);
      if (normalizedUid && normalizedLevel !== undefined) {
        officialScanner.enqueue(normalizedUid, normalizedLevel);
      }
    }
  }
  scheduleScan();
});

function scheduleScan(): void {
  if (!scanFrame) scanFrame = requestAnimationFrame(scan);
}

/** 从当前评论组件读取数据，并在作者区用主页链接或属性识别旧版评论。 */
function identify(row: HTMLElement, includeText = false): CommentIdentity {
  const root = row.shadowRoot ?? row;
  const user = root.querySelector('bili-comment-user-info')?.shadowRoot;
  const author = user?.querySelector('#user-name') ?? root.querySelector(
    '#user-avatar,.user-info .user-name,.user-name,.sub-user-name,.user .name,.user-face,.root-reply-avatar',
  );
  const link = author?.matches('a') ? author : author?.querySelector('a');
  const href = link?.getAttribute('href');
  const uid = commentId(author?.getAttribute('data-user-profile-id') ?? author?.getAttribute('data-user-id')
    ?? author?.getAttribute('data-mid') ?? link?.getAttribute('data-user-id'))
    ?? commentId(href?.match(/^(?:https?:)?\/\/space\.bilibili\.com\/([1-9]\d*)(?:[/?#]|$)/)?.[1]);
  const replyId = commentId(row.getAttribute('data-rpid') ?? row.getAttribute('data-id')
    ?? root.querySelector('.root-reply-avatar[data-root-reply-id]')?.getAttribute('data-root-reply-id'));
  const domNickname = (link?.textContent ?? author?.textContent ?? '').trim().slice(0, 64) || undefined;
  const domText = includeText
    ? (root.querySelector('bili-rich-text')?.shadowRoot?.querySelector('#contents')?.textContent
      ?? root.querySelector('.reply-content,.text,.text-con')?.textContent ?? '').trim() || undefined
    : undefined;
  if (!row.matches(NATIVE_ROW)) {
    return {
      uid,
      replyId,
      ...(domNickname ? { nickname: domNickname } : {}),
      ...(domText ? { text: domText } : {}),
    };
  }

  let identity: CommentIdentity = {};
  const readIdentity = (event: Event) => {
    identity = JSON.parse((event as CustomEvent<string>).detail) as CommentIdentity;
  };
  row.addEventListener(COMMENT_IDENTITY_EVENT, readIdentity);
  // dispatchEvent 同步执行，组件可能尚未渲染头像，此时仍可读取它持有的数据。
  row.dispatchEvent(new CustomEvent(COMMENT_IDENTITY_REQUEST, {
    bubbles: true, composed: true, detail: includeText ? 'report' : 'identity',
  }));
  row.removeEventListener(COMMENT_IDENTITY_EVENT, readIdentity);
  return {
    uid: commentId(identity.uid) ?? uid,
    replyId: commentId(identity.replyId) ?? replyId,
    rootId: commentId(identity.rootId),
    nickname: identity.nickname ?? domNickname,
    sign: includeText ? identity.sign : undefined,
    level: identity.level,
    isSeniorMember: includeText ? identity.isSeniorMember : undefined,
    jumpUrls: includeText ? identity.jumpUrls : undefined,
    hasPictures: includeText ? identity.hasPictures : undefined,
    text: includeText ? (identity.text ?? domText) : undefined,
  };
}

/** 从拦截索引或视频页 UP 主链接识别当前视频作者 UID，供共享白名单防误伤使用。 */
function detectVideoOwnerMid(aid?: string): string | undefined {
  if (aid) {
    const indexed = upperMids.get(aid);
    if (indexed) return indexed;
  }
  const ownerLinks = document.querySelectorAll<HTMLAnchorElement>(
    'a.up-name[href*="space.bilibili.com/"], .up-avatar-wrap a[href*="space.bilibili.com/"], .up-info-container a[href*="space.bilibili.com/"]',
  );
  for (const link of Array.from(ownerLinks)) {
    const matched = commentId(link.getAttribute('href')?.match(/space\.bilibili\.com\/([1-9]\d*)(?:[/?#]|$)/)?.[1]);
    if (matched) return matched;
  }
  return undefined;
}

function currentAid(): string | undefined {
  const params = commentArea?.querySelector('bili-comments')?.getAttribute('data-params')?.split(',');
  return params?.[0] === '1' ? commentId(params[1]) : undefined;
}

/** 旧版普通 HTML 把部分回复放在顶层节点里，折叠它主体的同时保留回复入口。 */
function rowBody(row: HTMLElement): HTMLElement[] {
  if (!row.matches('.bb-comment .list-item')) return [row];
  return Array.from(row.querySelectorAll<HTMLElement>('.user,.text,.text-con,.info,.user-face'))
    .filter(element => element.closest('.list-item') === row && !element.closest('.reply-box,.reply-item'));
}

function hide(row: HTMLElement): void {
  const root = row.getRootNode() as Document | ShadowRoot;
  if (!styled.has(root)) {
    const style = document.createElement('style');
    style.textContent = `[${HIDDEN}]{display:none!important}`;
    if (root instanceof Document) root.head.append(style);
    else root.append(style);
    styled.add(root);
  }
  if (!row.hasAttribute(HIDDEN)) row.setAttribute(HIDDEN, '');
  hidden.add(row);
}

function updateRow(row: HTMLElement, uid?: string): void {
  const blocked = uid !== undefined && isBlockedUid(uid);
  for (const body of rowBody(row)) {
    if (blocked) hide(body);
    else if (body.hasAttribute(HIDDEN)) {
      body.removeAttribute(HIDDEN);
      hidden.delete(body);
    }
  }
  if (row.matches(NATIVE_ROW)) updateMenu(row, blocked);
}

/** 主评论和楼中楼共用原生操作组件。菜单重新渲染后补上三分类标注项。 */
function updateMenu(row: HTMLElement, blocked: boolean): void {
  const actions = row.shadowRoot?.querySelector('bili-comment-action-buttons-renderer');
  const menuRoot = actions?.shadowRoot?.querySelector('bili-comment-menu')?.shadowRoot;
  const options = menuRoot?.querySelector('#options');
  const previous = menuItems.get(row);
  if (!blocked && previous && previous.length === COMMENT_MENU_ACTIONS.length
      && previous.every(item => item.parentElement === options)) {
    return;
  }
  if (previous) {
    for (const item of previous) item.remove();
    menuItems.delete(row);
  }
  if (blocked || !actions || !menuRoot || !options) return;

  if (!menuStyled.has(menuRoot)) {
    const style = document.createElement('style');
    style.textContent = `[${MENU_ITEM_ATTR}]:hover,[${MENU_ITEM_ATTR}]:hover *{color:#ff6699!important}`;
    menuRoot.append(style);
    menuStyled.add(menuRoot);
  }

  const created: HTMLLIElement[] = [];
  for (const action of COMMENT_MENU_ACTIONS) {
    const item = document.createElement('li');
    item.setAttribute(MENU_ITEM_ATTR, action.category);
    const choice = document.createElement('button');
    choice.type = 'button';
    choice.textContent = action.label;
    choice.style.cssText = MENU_BUTTON_STYLE;
    item.append(choice);
    item.addEventListener('click', event => {
      if (!event.isTrusted) return;
      event.stopPropagation();
      actions.dispatchEvent(new Event(COMMENT_MENU_CLOSE_EVENT, { bubbles: true, composed: true }));
      void submit(row, action.category);
    });
    options.append(item);
    created.push(item);
  }
  menuItems.set(row, created);
}

/** 逐层观察开放的 Shadow DOM，评论排序、翻页和展开回复时重新识别。 */
function scan(): void {
  scanFrame = 0;
  updateRoute();
  if (!isPageHydrated()) {
    void whenPageHydrated().then(scheduleScan);
    return;
  }
  const area = findCommentArea();
  if (area !== commentArea) {
    status.remove();
    for (const items of menuItems.values()) {
      for (const item of items) item.remove();
    }
    menuItems.clear();
    commentArea = area;
    observer.disconnect();
    observed.clear();
    if (area) observer.observe(area, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-params', 'data-user-id', 'data-mid', 'href'] });
  }
  if (!area) {
    for (const row of hidden) row.removeAttribute(HIDDEN);
    hidden.clear();
    return;
  }
  if (status.textContent && !status.isConnected) area.prepend(status);

  const aid = currentAid();
  const index = aid ? authors.get(aid) : undefined;
  function walk(node: Element | ShadowRoot): void {
    for (const element of Array.from(node.children)) {
      if (element === status || !(element instanceof HTMLElement)) continue;
      if (element.matches(ROW)) {
        const { uid, replyId, level } = identify(element);
        const resolvedUid = uid ?? (replyId ? index?.get(replyId) : undefined);
        updateRow(element, resolvedUid);
        if (resolvedUid && level !== undefined) officialScanner.enqueue(resolvedUid, level);
      }
      if (element.shadowRoot && element.localName.startsWith('bili-comment')) {
        if (!observed.has(element.shadowRoot)) {
          observer.observe(element.shadowRoot, { childList: true, subtree: true, attributes: true,
            attributeFilter: ['data-params', 'data-user-profile-id', 'href'] });
          observed.add(element.shadowRoot);
        }
        walk(element.shadowRoot);
      }
      if (!element.matches(`${NATIVE_ROW},.sub-reply-item`) && element.children.length) walk(element);
    }
  }
  walk(area);
  for (const row of hidden) if (!row.isConnected) hidden.delete(row);
  for (const row of menuItems.keys()) if (!row.isConnected) menuItems.delete(row);
  if ([...observed].some(root => !root.host.isConnected)) {
    observer.disconnect();
    observer.observe(area, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-params', 'data-user-id', 'data-mid', 'href'] });
    observed.clear();
    scheduleScan();
  }
}

async function submit(row: HTMLElement, category: CommentBlockCategory): Promise<void> {
  if (!enabled || resolvingAuthors.has(row)) return;
  resolvingAuthors.add(row);
  const path = location.pathname;
  const label = categoryShortLabel(category);
  setStatus('');
  try {
    const direct = identify(row, true);
    const { replyId, rootId } = direct;
    let aid = currentAid() ?? path.match(/^\/video\/av([1-9]\d{0,19})(?:\/|$)/i)?.[1];
    let uid = direct.uid ?? (aid && replyId ? authors.get(aid)?.get(replyId) : undefined);
    let text = typeof direct.text === 'string' ? direct.text.trim() : undefined;
    let nickname = direct.nickname;
    let sign = direct.sign;
    let level = direct.level;
    let isSeniorMember = direct.isSeniorMember;
    let jumpUrls = direct.jumpUrls;
    let hasPictures = direct.hasPictures;
    const bvid = path.match(/^\/video\/(BV[0-9A-Za-z]{10})/i)?.[1];
    if (!uid && replyId) {
      aid ??= bvid ? commentId((await BilibiliService.getVideoInfo(bvid)).aid) : undefined;
      if (aid) {
        const details = await BilibiliService.getCommentDetails(aid, replyId, rootId);
        uid = details.uid;
        text = details.text?.trim();
        nickname ??= details.nickname;
        sign ??= details.sign;
        level ??= details.level;
        isSeniorMember ??= details.isSeniorMember;
        jumpUrls ??= details.jumpUrls;
        hasPictures ??= details.hasPictures;
      }
    }
    if (!enabled || location.pathname !== path) return;
    if (!uid) throw new Error('评论缺少可核实的作者 UID');
    if (isBlockedUid(uid)) return;

    // 点击后立即在本机屏蔽并隐藏，不等待任何后端审核
    local.add(uid);
    publishRules();
    const canUpload = sharedBlocklistEnabled && sharedUploadEnabled;
    setStatus(canUpload
      ? `已在本机屏蔽此作者（${label}）`
      : `已在本机屏蔽（${label}）。当前未开启社区复核上传，仅保存于本机。`);
    void chrome.storage.local.set({ [LOCAL_PREFIX + uid]: true }).catch(error => {
      console.warn('【VideoAIGuard】本地屏蔽保存失败', error);
    });
    if (!canUpload) return;

    try {
      aid ??= bvid ? commentId((await BilibiliService.getVideoInfo(bvid)).aid) : undefined;
      if (aid && replyId && !text) {
        const details = await BilibiliService.getCommentDetails(aid, replyId, rootId);
        if (uid === details.uid) {
          text = details.text?.trim();
          nickname ??= details.nickname;
          sign ??= details.sign;
          level ??= details.level;
          isSeniorMember ??= details.isSeniorMember;
          jumpUrls ??= details.jumpUrls;
          hasPictures ??= details.hasPictures;
        }
      }
    } catch (error) {
      console.warn('【VideoAIGuard】无法获取举报评论原文', error);
    }
    if (!enabled || location.pathname !== path) return;
    if (!aid || !replyId || !text || text.length > 2000) {
      setStatus(`已在本机屏蔽（${label}）。缺少评论原文或编号，无法提交复核。`);
      return;
    }
    const ownerMid = detectVideoOwnerMid(aid);
    const isVideoOwner = Boolean(ownerMid && ownerMid === uid);
    const follower = await BilibiliService.getUserFollowerCount(uid);
    if (!enabled || location.pathname !== path) return;
    setStatus(`已在本机屏蔽（${label}），正在异步复核共享举报。`);
    const result = await CloudCacheService.reportAiComment({
      aid,
      replyId,
      uid,
      text,
      rootId,
      category,
      ...(nickname ? { nickname } : {}),
      ...(sign ? { sign } : {}),
      ...(level !== undefined ? { level } : {}),
      ...(isSeniorMember ? { isSeniorMember } : {}),
      ...(follower !== undefined ? { follower } : {}),
      ...(isVideoOwner ? { isVideoOwner } : {}),
      ...(jumpUrls?.length ? { jumpUrls } : {}),
      ...(hasPictures ? { hasPictures } : {}),
    });
    if (!enabled || location.pathname !== path) return;
    if (result?.reason === 'whitelisted' && result.whitelistReason) {
      setStatus(`已在本机屏蔽（${label}）。${whitelistNotice(result.whitelistReason)}`);
      return;
    }
    setStatus(result?.reason === 'bili_official'
      ? `已在本机屏蔽（${label}），命中 B 站官方 AI 标记并加入共享名单。`
      : result?.shared === true ? `已在本机屏蔽（${label}），并加入共享名单。`
        : result?.shared === false ? `已在本机屏蔽（${label}）。复核未达到共享标准。`
          : `已在本机屏蔽（${label}）。暂时无法完成共享复核。`);
  } catch (error) {
    console.warn('【VideoAIGuard】评论标注失败', error);
    if (location.pathname === path) setStatus('无法识别评论作者');
  } finally {
    resolvingAuthors.delete(row);
  }
}

/** 初次打开使用本机名单，同时按开关决定是否获取云端已发布的 UID。 */
void (async () => {
  const stored = await chrome.storage.local.get(null);
  const initialFlags = await loadFeatureFlags();
  enabled = isCommentBlockingEnabledForPlatform(initialFlags, 'bilibili');
  sharedBlocklistEnabled = initialFlags.enableSharedBlocklist;
  sharedUploadEnabled = initialFlags.enableSharedBlocklistUpload;
  officialScanEnabled = enabled && initialFlags.enableBilibiliOfficialAiScan;
  officialScanner.setEnabled(officialScanEnabled);
  local = new Set(Object.keys(stored).filter(key => key.startsWith(LOCAL_PREFIX) && stored[key] === true)
    .map(key => key.slice(LOCAL_PREFIX.length)));
  shared = new Set(Array.isArray(stored[SHARED_KEY]) ? stored[SHARED_KEY] : []);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    let refresh = false;
    if (changes.enableExtension || changes.enableAiDetection || changes.enableAiCommentBlocking
      || changes.enableBilibiliCommentBlocking || changes.enableSharedBlocklist
      || changes.enableSharedBlocklistUpload || changes.enableBilibiliOfficialAiScan) {
      void loadFeatureFlags().then((flags) => {
        const nextEnabled = isCommentBlockingEnabledForPlatform(flags, 'bilibili');
        const nextSharedEnabled = flags.enableSharedBlocklist;
        const nextOfficialScanEnabled = nextEnabled && flags.enableBilibiliOfficialAiScan;
        const rulesChanged = enabled !== nextEnabled || sharedBlocklistEnabled !== nextSharedEnabled;
        enabled = nextEnabled;
        sharedBlocklistEnabled = nextSharedEnabled;
        sharedUploadEnabled = flags.enableSharedBlocklistUpload;
        officialScanEnabled = nextOfficialScanEnabled;
        officialScanner.setEnabled(officialScanEnabled);
        if (enabled && sharedBlocklistEnabled) void syncShared();
        if (rulesChanged) publishRules();
      });
    }
    if (changes.cloudCacheOrigins && enabled && sharedBlocklistEnabled) {
      void syncShared(true);
    }
    if (changes[SHARED_KEY]) {
      shared = new Set(changes[SHARED_KEY].newValue ?? []);
      if (sharedBlocklistEnabled) refresh = true;
    }
    for (const [key, change] of Object.entries(changes)) {
      if (!key.startsWith(LOCAL_PREFIX)) continue;
      const uid = key.slice(LOCAL_PREFIX.length);
      if (change.newValue === true) local.add(uid);
      else local.delete(uid);
      refresh = true;
    }
    if (refresh) publishRules();
  });
  pageObserver.observe(document, { childList: true, subtree: true });
  window.addEventListener('popstate', scheduleScan);
  window.setInterval(() => {
    if (enabled && sharedBlocklistEnabled && !document.hidden) void syncShared();
  }, SHARED_SYNC_MS);
  document.addEventListener('visibilitychange', () => {
    officialScanner.handleVisibilityChange();
    if (enabled && sharedBlocklistEnabled && !document.hidden) void syncShared();
  });
  publishRules();
  if (enabled && sharedBlocklistEnabled) void syncShared();
})().catch(error => console.warn('【VideoAIGuard】评论标注初始化失败', error));

async function syncShared(force = false): Promise<void> {
  if (!enabled || !sharedBlocklistEnabled) return;
  if (!force && Date.now() - lastSharedSync < SHARED_SYNC_MS) return;
  lastSharedSync = Date.now();
  try {
    const uids = await CloudCacheService.fetchAiCommentBlocklist();
    if (uids && enabled && sharedBlocklistEnabled) {
      await chrome.storage.local.set({ [SHARED_KEY]: uids });
    }
  } catch (error) {
    console.warn('【VideoAIGuard】共享评论名单保存失败', error);
  }
}
