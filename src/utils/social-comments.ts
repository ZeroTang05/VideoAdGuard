/**
 * 小红书与抖音网页端评论屏蔽核心协议、ID 解析与响应体过滤纯函数。
 * 与页面脚本（MAIN world）及隔离脚本（ISOLATED world）共用，便于单元测试。
 */

export type SocialPlatform = 'xiaohongshu' | 'douyin';

export const SOCIAL_COMMENT_RULES_EVENT = 'videoaiguard:social-comment-rules';
export const SOCIAL_COMMENT_INDEX_EVENT = 'videoaiguard:social-comment-index';

export interface SocialCommentRules {
  enabled: boolean;
  authors: string[];
}

export interface SocialCommentMeta {
  commentId: string;
  contentId: string;
  authorId: string;
  rootCommentId?: string;
  text?: string;
  nickname?: string;
  sign?: string;
  follower?: number;
  hasPictures?: boolean;
  isAuthor?: boolean;
  rawUid?: string;
}

export interface SocialCommentApiTarget {
  platform: SocialPlatform;
  kind: 'root' | 'sub';
}

export interface SocialFilterResult {
  items: SocialCommentMeta[];
  changed: boolean;
}

const XHS_ID_PATTERN = /^[0-9a-zA-Z_-]{8,64}$/;
const DOUYIN_SEC_UID_PATTERN = /^[0-9a-zA-Z_-]{10,128}$/;
const DOUYIN_NUMERIC_ID_PATTERN = /^[1-9]\d{0,24}$/;

/** 根据页面主机名识别当前所属社交平台。 */
export function detectSocialPlatform(hostname: string): SocialPlatform | null {
  const host = hostname.trim().toLowerCase();
  if (host === 'xiaohongshu.com' || host.endsWith('.xiaohongshu.com')) return 'xiaohongshu';
  if (host === 'douyin.com' || host.endsWith('.douyin.com')) return 'douyin';
  return null;
}

/** 校验并标准化小红书对象 ID（评论 ID、笔记 ID、用户 ID）。 */
export function normalizeXhsId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return XHS_ID_PATTERN.test(trimmed) ? trimmed : undefined;
}

/** 校验并标准化抖音加密用户标识 sec_uid。 */
export function normalizeDouyinSecUid(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return DOUYIN_SEC_UID_PATTERN.test(trimmed) ? trimmed : undefined;
}

/** 校验并标准化抖音数字型 ID（cid、aweme_id、uid）。 */
export function normalizeDouyinCommentId(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    value = String(value);
  }
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return DOUYIN_NUMERIC_ID_PATTERN.test(trimmed) ? trimmed : undefined;
}

/** 从小红书用户主页链接中提取 user_id。 */
export function extractXhsUserIdFromHref(href: string | null | undefined): string | undefined {
  if (!href) return undefined;
  const match = href.match(/\/user\/profile\/([^/?#]+)/);
  return match ? normalizeXhsId(decodeURIComponentSafe(match[1])) : undefined;
}

/** 从抖音用户主页链接中提取 sec_uid。 */
export function extractDouyinSecUidFromHref(href: string | null | undefined): string | undefined {
  if (!href) return undefined;
  const match = href.match(/\/user\/([^/?#]+)/);
  return match ? normalizeDouyinSecUid(decodeURIComponentSafe(match[1])) : undefined;
}

/** 从抖音原生更多菜单触发器 id（tooltip_<comment_id>）提取评论 ID。 */
export function extractDouyinCommentIdFromTooltipId(id: string | null | undefined): string | undefined {
  if (!id || !id.startsWith('tooltip_')) return undefined;
  return normalizeDouyinCommentId(id.slice('tooltip_'.length));
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** 判断请求 URL 是否为对应平台需要拦截的一级或二级评论接口。 */
export function matchSocialCommentApi(platform: SocialPlatform, url: URL): SocialCommentApiTarget | null {
  const pathname = url.pathname.replace(/\/+$/, '');
  if (platform === 'xiaohongshu') {
    if (url.origin !== 'https://edith.xiaohongshu.com') return null;
    if (pathname === '/api/sns/web/v2/comment/page') return { platform, kind: 'root' };
    if (pathname === '/api/sns/web/v2/comment/sub/page') return { platform, kind: 'sub' };
    return null;
  }
  if (url.origin !== 'https://www.douyin.com') return null;
  if (pathname === '/aweme/v1/web/comment/list' || pathname === '/aweme/v2/web/comment/list') {
    return { platform, kind: 'root' };
  }
  if (pathname === '/aweme/v1/web/comment/list/reply' || pathname === '/aweme/v2/web/comment/list/reply') {
    return { platform, kind: 'sub' };
  }
  return null;
}

interface XhsUserInfo {
  user_id?: unknown;
  nickname?: unknown;
}

interface XhsCommentItem {
  id?: unknown;
  note_id?: unknown;
  content?: unknown;
  pictures?: unknown;
  show_tags?: unknown;
  sub_comment_count?: unknown;
  sub_comments?: unknown;
  target_comment?: { id?: unknown } | null;
  user_info?: XhsUserInfo | null;
}

interface XhsCommentPayload {
  code?: unknown;
  data?: {
    comments?: unknown;
  } | null;
}

function readXhsMeta(item: XhsCommentItem, fallbackRootId?: string): SocialCommentMeta | null {
  const commentId = normalizeXhsId(item?.id);
  const contentId = normalizeXhsId(item?.note_id);
  const authorId = normalizeXhsId(item?.user_info?.user_id);
  if (!commentId || !contentId || !authorId) return null;
  const rootCommentId = normalizeXhsId(item?.target_comment?.id) ?? normalizeXhsId(fallbackRootId);
  const text = typeof item.content === 'string' ? item.content.trim() : undefined;
  const nickname = typeof item.user_info?.nickname === 'string' ? item.user_info.nickname.trim() : undefined;
  const hasPictures = Array.isArray(item.pictures) && item.pictures.length > 0;
  const isAuthor = Array.isArray(item.show_tags) && item.show_tags.includes('is_author');
  return {
    commentId,
    contentId,
    authorId,
    ...(rootCommentId ? { rootCommentId } : {}),
    ...(text ? { text } : {}),
    ...(nickname ? { nickname } : {}),
    ...(hasPictures ? { hasPictures: true } : {}),
    ...(isAuthor ? { isAuthor: true } : {}),
  };
}

/**
 * 过滤小红书一级与二级评论响应。
 * 二级评论命中即移除；一级评论在无子回复时直接移除，存在子回复时留壳交由 DOM 隐藏主体。
 */
export function filterXhsCommentPayload(
  payload: unknown,
  blocked: ReadonlySet<string>,
  kind: 'root' | 'sub',
  queryRootCommentId?: string,
): SocialFilterResult {
  const items: SocialCommentMeta[] = [];
  let changed = false;
  if (!payload || typeof payload !== 'object') return { items, changed };

  const root = payload as XhsCommentPayload;
  if (root.code !== 0 || !root.data || !Array.isArray(root.data.comments)) {
    return { items, changed };
  }

  const rawComments = root.data.comments as XhsCommentItem[];
  const filtered = rawComments.filter((comment) => {
    if (!comment || typeof comment !== 'object') return true;
    const meta = readXhsMeta(comment, kind === 'sub' ? queryRootCommentId : undefined);
    if (meta) items.push(meta);

    if (kind === 'sub') {
      if (meta && blocked.has(meta.authorId)) {
        changed = true;
        return false;
      }
      return true;
    }

    if (Array.isArray(comment.sub_comments)) {
      const subs = comment.sub_comments as XhsCommentItem[];
      const nextSubs = subs.filter((sub) => {
        if (!sub || typeof sub !== 'object') return true;
        const subMeta = readXhsMeta(sub, meta?.commentId);
        if (subMeta) items.push(subMeta);
        if (subMeta && blocked.has(subMeta.authorId)) {
          changed = true;
          return false;
        }
        return true;
      });
      if (nextSubs.length !== subs.length) {
        comment.sub_comments = nextSubs;
      }
    }

    const subCount = Number(comment.sub_comment_count ?? 0);
    const hasRemainingSubs = Array.isArray(comment.sub_comments) && comment.sub_comments.length > 0;
    const canRemove = (!Number.isFinite(subCount) || subCount <= 0) && !hasRemainingSubs;
    if (meta && blocked.has(meta.authorId) && canRemove) {
      changed = true;
      return false;
    }
    return true;
  });

  if (filtered.length !== rawComments.length) {
    root.data.comments = filtered;
  }
  return { items, changed };
}

interface DouyinUserInfo {
  uid?: unknown;
  sec_uid?: unknown;
  nickname?: unknown;
  signature?: unknown;
  follower_count?: unknown;
}

interface DouyinCommentItem {
  cid?: unknown;
  aweme_id?: unknown;
  text?: unknown;
  image_list?: unknown;
  reply_id?: unknown;
  root_comment_id?: unknown;
  reply_comment_total?: unknown;
  reply_comment?: unknown;
  label_text?: unknown;
  label_type?: unknown;
  user?: DouyinUserInfo | null;
}

interface DouyinCommentPayload {
  status_code?: unknown;
  comments?: unknown;
}

function readDouyinMeta(
  item: DouyinCommentItem,
  kind: 'root' | 'sub',
  fallbackContentId?: string,
): SocialCommentMeta | null {
  const commentId = normalizeDouyinCommentId(item?.cid);
  const contentId = normalizeDouyinCommentId(item?.aweme_id) ?? normalizeDouyinCommentId(fallbackContentId);
  const authorId = normalizeDouyinSecUid(item?.user?.sec_uid);
  if (!commentId || !contentId || !authorId) return null;
  const rawUid = normalizeDouyinCommentId(item?.user?.uid);
  const rootCommentId = kind === 'sub'
    ? (normalizeDouyinCommentId(item?.root_comment_id)
      ?? (item?.reply_id !== '0' ? normalizeDouyinCommentId(item?.reply_id) : undefined))
    : undefined;
  const text = typeof item.text === 'string' ? item.text.trim() : undefined;
  const nickname = typeof item.user?.nickname === 'string' ? item.user.nickname.trim() : undefined;
  const sign = typeof item.user?.signature === 'string' ? item.user.signature.trim().slice(0, 300) : undefined;
  const follower = typeof item.user?.follower_count === 'number'
    && Number.isSafeInteger(item.user.follower_count)
    && item.user.follower_count >= 0
    ? item.user.follower_count
    : undefined;
  const hasPictures = Array.isArray(item.image_list) && item.image_list.length > 0;
  const isAuthor = item.label_text === '作者' || item.label_type === 1;
  return {
    commentId,
    contentId,
    authorId,
    ...(rawUid ? { rawUid } : {}),
    ...(rootCommentId ? { rootCommentId } : {}),
    ...(text ? { text } : {}),
    ...(nickname ? { nickname } : {}),
    ...(sign ? { sign } : {}),
    ...(follower !== undefined ? { follower } : {}),
    ...(hasPictures ? { hasPictures: true } : {}),
    ...(isAuthor ? { isAuthor: true } : {}),
  };
}

/**
 * 过滤抖音一级与二级评论响应。
 * 以 user.sec_uid 为作者主键，二级评论命中即移除，一级评论无楼中楼时直接移除。
 */
export function filterDouyinCommentPayload(
  payload: unknown,
  blocked: ReadonlySet<string>,
  kind: 'root' | 'sub',
  fallbackContentId?: string,
): SocialFilterResult {
  const items: SocialCommentMeta[] = [];
  let changed = false;
  if (!payload || typeof payload !== 'object') return { items, changed };

  const root = payload as DouyinCommentPayload;
  if (root.status_code !== 0 || !Array.isArray(root.comments)) {
    return { items, changed };
  }

  const rawComments = root.comments as DouyinCommentItem[];
  const filtered = rawComments.filter((comment) => {
    if (!comment || typeof comment !== 'object') return true;
    const meta = readDouyinMeta(comment, kind, fallbackContentId);
    if (meta) items.push(meta);

    if (kind === 'sub') {
      if (meta && blocked.has(meta.authorId)) {
        changed = true;
        return false;
      }
      return true;
    }

    if (Array.isArray(comment.reply_comment)) {
      const subs = comment.reply_comment as DouyinCommentItem[];
      const nextSubs = subs.filter((sub) => {
        if (!sub || typeof sub !== 'object') return true;
        const subMeta = readDouyinMeta(sub, 'sub');
        if (subMeta) items.push(subMeta);
        if (subMeta && blocked.has(subMeta.authorId)) {
          changed = true;
          return false;
        }
        return true;
      });
      if (nextSubs.length !== subs.length) {
        comment.reply_comment = nextSubs;
      }
    }

    const replyTotal = Number(comment.reply_comment_total ?? 0);
    const hasRemainingReplies = Array.isArray(comment.reply_comment) && comment.reply_comment.length > 0;
    const canRemove = (!Number.isFinite(replyTotal) || replyTotal <= 0) && !hasRemainingReplies;
    if (meta && blocked.has(meta.authorId) && canRemove) {
      changed = true;
      return false;
    }
    return true;
  });

  if (filtered.length !== rawComments.length) {
    root.comments = filtered;
  }
  return { items, changed };
}
