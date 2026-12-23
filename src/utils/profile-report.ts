/**
 * 三平台（B 站 / 抖音 / 小红书）用户个人主页 URL 识别、画像文本解析与跨脚本事件协议。
 */
import { commentId } from './comment-replies';
import { normalizeDouyinSecUid, normalizeXhsId } from './social-comments';

export type ProfilePlatform = 'bilibili' | 'douyin' | 'xiaohongshu';

export const SOCIAL_PROFILE_EVENT = 'videoaiguard:social-profile';

export interface ProfileTarget {
  platform: ProfilePlatform;
  authorId: string;
}

export interface SocialProfileSnapshot {
  platform: 'douyin' | 'xiaohongshu';
  authorId: string;
  nickname?: string;
  sign?: string;
  follower?: number;
}

/** 识别当前 URL 是否为三平台之一的他人个人主页，并提取平台与作者主键。 */
export function parseProfileUrl(rawUrl: string): ProfileTarget | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = url.hostname.trim().toLowerCase();

  if (host === 'space.bilibili.com') {
    const match = url.pathname.match(/^\/([1-9]\d{0,19})(?:\/|$)/);
    const uid = match ? commentId(match[1]) : undefined;
    return uid ? { platform: 'bilibili', authorId: uid } : null;
  }

  if (host === 'douyin.com' || host.endsWith('.douyin.com')) {
    const match = url.pathname.match(/^\/user\/([^/?#]+)/);
    const secUid = match ? normalizeDouyinSecUid(decodeURIComponentSafe(match[1])) : undefined;
    if (!secUid || secUid === 'self') return null;
    return { platform: 'douyin', authorId: secUid };
  }

  if (host === 'xiaohongshu.com' || host.endsWith('.xiaohongshu.com')) {
    const match = url.pathname.match(/^\/user\/profile\/([^/?#]+)/);
    const userId = match ? normalizeXhsId(decodeURIComponentSafe(match[1])) : undefined;
    return userId ? { platform: 'xiaohongshu', authorId: userId } : null;
  }

  return null;
}

/** 解析中文数量缩写（如 1.2万、3.5w、1,234）为整数。 */
export function parseCompactCount(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/,/g, '').replace(/\s+/g, '').trim();
  const match = cleaned.match(/(\d+(?:\.\d+)?)(亿|万|[wW])?/);
  if (!match) return undefined;
  const base = Number(match[1]);
  if (!Number.isFinite(base) || base < 0) return undefined;
  const unit = match[2];
  const multiplier = unit === '亿' ? 100_000_000 : (unit === '万' || unit === 'w' || unit === 'W') ? 10_000 : 1;
  const value = Math.round(base * multiplier);
  return Number.isSafeInteger(value) ? value : undefined;
}

/** 从 B 站空间等级文案或图标类名中提取 0~6 整数等级。 */
export function parseBilibiliLevelText(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const match = raw.match(/(?:lv|level)[\s._-]*([0-6])(?:\b|[^\d])/i);
  if (!match) return undefined;
  const level = Number(match[1]);
  return Number.isSafeInteger(level) && level >= 0 && level <= 6 ? level : undefined;
}

/** 从抖音个人主页接口 payload 中提取基础作者画像。 */
export function extractDouyinProfileFromPayload(payload: unknown): SocialProfileSnapshot | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as {
    status_code?: unknown;
    user?: {
      sec_uid?: unknown;
      nickname?: unknown;
      signature?: unknown;
      follower_count?: unknown;
    } | null;
  };
  if (root.status_code !== 0 || !root.user) return null;
  const authorId = normalizeDouyinSecUid(root.user.sec_uid);
  if (!authorId) return null;
  const nickname = typeof root.user.nickname === 'string' ? root.user.nickname.trim().slice(0, 80) : undefined;
  const sign = typeof root.user.signature === 'string' ? root.user.signature.trim().slice(0, 300) : undefined;
  const follower = typeof root.user.follower_count === 'number'
    && Number.isSafeInteger(root.user.follower_count)
    && root.user.follower_count >= 0
    ? root.user.follower_count
    : undefined;
  return {
    platform: 'douyin',
    authorId,
    ...(nickname ? { nickname } : {}),
    ...(sign ? { sign } : {}),
    ...(follower !== undefined ? { follower } : {}),
  };
}

/** 清理页面标题后缀以兜底提取账号名称。 */
export function extractNicknameFromTitle(platform: ProfilePlatform, title: string): string {
  const trimmed = title.trim();
  if (!trimmed) return '';
  if (platform === 'bilibili') {
    return trimmed.replace(/的个人空间.*$/, '').replace(/\s*-\s*哔哩哔哩.*$/, '').trim().slice(0, 80);
  }
  if (platform === 'douyin') {
    return trimmed.replace(/的主页.*$/, '').replace(/\s*-\s*抖音.*$/, '').trim().slice(0, 80);
  }
  return trimmed.replace(/\s*[-–—]\s*小红书.*$/, '').trim().slice(0, 80);
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
