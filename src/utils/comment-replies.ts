/** 评论接口数据与跨脚本事件。UID、评论编号和投稿编号均使用字符串。 */
export const COMMENT_RULES_EVENT = 'videoaiguard:comment-rules';
export const COMMENT_INDEX_EVENT = 'videoaiguard:comment-index';
export const COMMENT_IDENTITY_REQUEST = 'videoaiguard:comment-identity-request';
export const COMMENT_IDENTITY_EVENT = 'videoaiguard:comment-identity';
export const COMMENT_MENU_CLOSE_EVENT = 'videoaiguard:comment-menu-close';

export type CommentBlockCategory = 'ai' | 'ad' | 'scam';
export type CommentWhitelistReason = 'video_owner' | 'level_6' | 'high_followers';

export interface CommentIdentity {
  replyId?: string;
  uid?: string;
  rootId?: string;
  text?: string;
  nickname?: string;
  level?: number;
}

export interface CommentRules {
  enabled: boolean;
  uids: string[];
}

export function commentId(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value);
  return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value) ? value : undefined;
}

export function commentLevel(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 6 ? value : undefined;
}

interface Reply {
  rpid_str?: string;
  rpid?: number;
  mid_str?: string;
  mid?: number;
  member?: {
    mid?: string;
    uname?: string;
    level_info?: { current_level?: number };
  };
  root_str?: string;
  root?: number;
  content?: { message?: string };
  replies?: Reply[] | null;
  rcount?: number;
  count?: number;
}

interface ReplyPayload {
  code: number;
  data?: {
    replies?: Reply[] | null;
    top_replies?: Reply[] | null;
    root?: Reply | null;
    top?: { upper?: Reply | null; admin?: Reply | null; vote?: Reply | null } | null;
    upper?: { top?: Reply | null };
  };
}

export function readReplyIdentity(reply: Reply | null | undefined, includeText = false): CommentIdentity {
  const nickname = typeof reply?.member?.uname === 'string' ? reply.member.uname.trim() : undefined;
  const level = commentLevel(reply?.member?.level_info?.current_level);
  return {
    replyId: commentId(reply?.rpid_str ?? reply?.rpid),
    uid: commentId(reply?.mid_str ?? reply?.member?.mid ?? reply?.mid),
    rootId: commentId(reply?.root_str) ?? commentId(reply?.root),
    ...(nickname ? { nickname } : {}),
    ...(level !== undefined ? { level } : {}),
    ...(includeText && typeof reply?.content?.message === 'string' ? { text: reply.content.message } : {}),
  };
}

/** 先记录所有作者，再过滤单条评论。保留带回复的顶层评论和服务端分页信息。 */
export function filterCommentReplies(
  payload: ReplyPayload,
  blocked: ReadonlySet<string>,
  nested: boolean,
): { authors: Array<[string, string]>; levels: Array<[string, number]>; changed: boolean } {
  const authors: Array<[string, string]> = [];
  const levelMap = new Map<string, number>();
  const data = payload?.code === 0 ? payload.data : undefined;
  let changed = false;
  if (!data) return { authors, levels: [], changed };

  function recordIdentity(identity: CommentIdentity): void {
    if (identity.replyId && identity.uid) authors.push([identity.replyId, identity.uid]);
    if (identity.uid && identity.level !== undefined && !levelMap.has(identity.uid)) {
      levelMap.set(identity.uid, identity.level);
    }
  }

  function visit(reply: Reply, isNested: boolean): boolean {
    const identity = readReplyIdentity(reply);
    recordIdentity(identity);
    const { uid } = identity;
    const canRemove = isNested || (reply.rcount === 0 && !reply.count && !reply.replies?.length);
    if (Array.isArray(reply.replies)) reply.replies = reply.replies.filter(child => visit(child, true));
    if (uid && blocked.has(uid) && canRemove) {
      changed = true;
      return false;
    }
    return true;
  }

  if (data.root) {
    const root = data.root;
    recordIdentity(readReplyIdentity(root));
    if (Array.isArray(root.replies)) root.replies = root.replies.filter(child => visit(child, true));
  }
  if (Array.isArray(data.replies)) data.replies = data.replies.filter(reply => visit(reply, nested));
  if (Array.isArray(data.top_replies)) data.top_replies = data.top_replies.filter(reply => visit(reply, false));
  if (data.top) {
    for (const key of ['upper', 'admin', 'vote'] as const) {
      const reply = data.top[key];
      if (reply && !visit(reply, false)) data.top[key] = null;
    }
  }
  if (data.upper?.top && !visit(data.upper.top, false)) data.upper.top = null;
  return { authors, levels: [...levelMap.entries()], changed };
}
