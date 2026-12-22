/**
 * 三平台（B 站 / 抖音 / 小红书）本地外部黑名单读写、校验与 JSON 备份导入导出工具。
 * 与 content script 使用同一套 chrome.storage.local 键前缀，修改后各页面实时同步生效。
 */

export type BlocklistPlatform = 'bilibili' | 'douyin' | 'xiaohongshu';

export interface LocalBlocklistData {
  bilibili: string[];
  douyin: string[];
  xiaohongshu: string[];
}

export interface SharedBlocklistCounts {
  bilibili: number;
  douyin: number;
  xiaohongshu: number;
}

export interface BlocklistBackupPayload {
  version: 1;
  exportedAt: string;
  platforms: LocalBlocklistData;
}

const BILI_LOCAL_PREFIX = 'aiCommentBlocked:';
const DOUYIN_LOCAL_PREFIX = 'socialCommentBlocked:douyin:';
const XHS_LOCAL_PREFIX = 'socialCommentBlocked:xiaohongshu:';

const BILI_ID_RE = /^[1-9]\d{0,19}$/;
const DOUYIN_ID_RE = /^[0-9a-zA-Z_-]{10,128}$/;
const XHS_ID_RE = /^[0-9a-zA-Z_-]{8,64}$/;

/** 根据平台与作者 ID 构造本机存储键名。 */
export function localBlockStorageKey(platform: BlocklistPlatform, authorId: string): string {
  if (platform === 'bilibili') return `${BILI_LOCAL_PREFIX}${authorId}`;
  return `socialCommentBlocked:${platform}:${authorId}`;
}

/** 校验并规范化对应平台的账号 ID（支持直接粘贴主页链接自动提取 ID）。 */
export function normalizeBlockAuthorId(platform: BlocklistPlatform, raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (platform === 'bilibili') {
    const matched = trimmed.match(/space\.bilibili\.com\/([1-9]\d{0,19})/i)?.[1] ?? trimmed;
    return BILI_ID_RE.test(matched) ? matched : null;
  }
  if (platform === 'douyin') {
    const matched = trimmed.match(/douyin\.com\/user\/([0-9a-zA-Z_-]{10,128})/i)?.[1] ?? trimmed;
    return DOUYIN_ID_RE.test(matched) ? matched : null;
  }
  const matched = trimmed.match(/xiaohongshu\.com\/user\/profile\/([0-9a-zA-Z_-]{8,64})/i)?.[1] ?? trimmed;
  return XHS_ID_RE.test(matched) ? matched : null;
}

/** 从 chrome.storage.local 全量对象中提取三平台本机屏蔽名单与云端共享副本数量。 */
export function parseBlocklistFromStorage(stored: Record<string, unknown>): {
  local: LocalBlocklistData;
  sharedCounts: SharedBlocklistCounts;
} {
  const bilibili: string[] = [];
  const douyin: string[] = [];
  const xiaohongshu: string[] = [];

  for (const [key, value] of Object.entries(stored)) {
    if (value !== true) continue;
    if (key.startsWith(BILI_LOCAL_PREFIX)) {
      const id = key.slice(BILI_LOCAL_PREFIX.length);
      if (BILI_ID_RE.test(id)) bilibili.push(id);
    } else if (key.startsWith(DOUYIN_LOCAL_PREFIX)) {
      const id = key.slice(DOUYIN_LOCAL_PREFIX.length);
      if (DOUYIN_ID_RE.test(id)) douyin.push(id);
    } else if (key.startsWith(XHS_LOCAL_PREFIX)) {
      const id = key.slice(XHS_LOCAL_PREFIX.length);
      if (XHS_ID_RE.test(id)) xiaohongshu.push(id);
    }
  }

  bilibili.sort();
  douyin.sort();
  xiaohongshu.sort();

  const sharedCounts: SharedBlocklistCounts = {
    bilibili: Array.isArray(stored.aiCommentReviewedSharedUids) ? stored.aiCommentReviewedSharedUids.length : 0,
    douyin: Array.isArray(stored['socialCommentReviewedShared:douyin'])
      ? (stored['socialCommentReviewedShared:douyin'] as unknown[]).length
      : 0,
    xiaohongshu: Array.isArray(stored['socialCommentReviewedShared:xiaohongshu'])
      ? (stored['socialCommentReviewedShared:xiaohongshu'] as unknown[]).length
      : 0,
  };

  return { local: { bilibili, douyin, xiaohongshu }, sharedCounts };
}

/** 构造三平台账号主页直达链接。 */
export function buildProfileUrl(platform: BlocklistPlatform, authorId: string): string {
  if (platform === 'bilibili') return `https://space.bilibili.com/${encodeURIComponent(authorId)}`;
  if (platform === 'douyin') return `https://www.douyin.com/user/${encodeURIComponent(authorId)}`;
  return `https://www.xiaohongshu.com/user/profile/${encodeURIComponent(authorId)}`;
}

/** 导出本机外部黑名单为标准 JSON 备份字符串。 */
export function serializeBlocklistBackup(data: LocalBlocklistData, now = new Date()): string {
  const payload: BlocklistBackupPayload = {
    version: 1,
    exportedAt: now.toISOString(),
    platforms: {
      bilibili: [...new Set(data.bilibili)].sort(),
      douyin: [...new Set(data.douyin)].sort(),
      xiaohongshu: [...new Set(data.xiaohongshu)].sort(),
    },
  };
  return JSON.stringify(payload, null, 2);
}

/** 解析并校验用户导入的黑名单 JSON 备份，自动去重并过滤非法 ID。 */
export function parseBlocklistBackup(rawJson: string): LocalBlocklistData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('备份文件不是有效的 JSON 格式');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('备份文件结构无效');
  }
  const root = parsed as Record<string, unknown>;
  const container = (root.platforms && typeof root.platforms === 'object'
    ? root.platforms
    : root) as Record<string, unknown>;

  const collect = (platform: BlocklistPlatform): string[] => {
    const list = container[platform];
    if (!Array.isArray(list)) return [];
    const seen = new Set<string>();
    for (const item of list) {
      if (typeof item !== 'string') continue;
      const valid = normalizeBlockAuthorId(platform, item);
      if (valid) seen.add(valid);
    }
    return [...seen].sort();
  };

  return {
    bilibili: collect('bilibili'),
    douyin: collect('douyin'),
    xiaohongshu: collect('xiaohongshu'),
  };
}
