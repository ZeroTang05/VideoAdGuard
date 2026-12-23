/**
 * 多源共享缓存客户端：
 * - 读取/复用：按优先级先访问主用后端，主用未命中或请求失败时依次回退备用后端。
 * - 上传/反馈：默认并行上传至全部已配置后端，任一成功即返回成功。
 */
import { RemoteAdRecord, RemoteAiScriptRecord } from '../types/cloud-cache';
import { AI_SCRIPT_CRITERIA_VERSION } from './prompt';
import { loadCloudCacheOrigins } from './cloud-config';
import type { VideoPart } from './bilibili';
import type { CommentBlockCategory, CommentWhitelistReason } from '../utils/comment-replies';
import type { SocialPlatform } from '../utils/social-comments';
import type { ProfilePlatform } from '../utils/profile-report';

/** 首页批量查询返回的单视频数据 */
export interface RemoteBatchItem {
  ad: RemoteAdRecord | null;
  aiScript: RemoteAiScriptRecord | null;
  aiScriptLabel?: boolean;
}

export type RemoteAiScriptResult =
  | { source: 'user'; isAiScript: boolean }
  | { source: 'ai'; record: RemoteAiScriptRecord; matchedPart: boolean };

function getClientVersion(): string {
  try {
    const version = chrome.runtime?.getManifest?.().version;
    if (typeof version === 'string' && version.trim()) return version.trim();
  } catch {
    // 非扩展测试环境回退
  }
  return '2.0.3';
}

const UNSUPPORTED_ROUTE_TTL_MS = 30 * 60 * 1000;
const unsupportedRoutes = new Map<string, number>();

/** 将含动态 BV 号或查询参数的请求路径归一为路由键，供按节点缓存不支持的 404 接口。 */
export function normalizeRouteKey(path: string): string {
  const pathname = path.split('?', 1)[0] || path;
  if (pathname.startsWith('/api/cache/')) return '/api/cache/:bvid';
  if (pathname.startsWith('/api/ai-script/')) return '/api/ai-script/:bvid';
  return pathname;
}

export function isRouteUnsupported(origin: string, path: string, now = Date.now()): boolean {
  const key = `${origin}::${normalizeRouteKey(path)}`;
  const expiresAt = unsupportedRoutes.get(key);
  if (expiresAt === undefined) return false;
  if (now >= expiresAt) {
    unsupportedRoutes.delete(key);
    return false;
  }
  return true;
}

export function markRouteUnsupported(origin: string, path: string, now = Date.now()): void {
  unsupportedRoutes.set(`${origin}::${normalizeRouteKey(path)}`, now + UNSUPPORTED_ROUTE_TTL_MS);
}

export function clearUnsupportedRoutes(): void {
  unsupportedRoutes.clear();
}

export interface AiCommentReport {
  aid: string;
  replyId: string;
  uid: string;
  text: string;
  rootId?: string;
  category: CommentBlockCategory;
  nickname?: string;
  sign?: string;
  level?: number;
  isSeniorMember?: boolean;
  follower?: number;
  isVideoOwner?: boolean;
  jumpUrls?: Array<{ title: string; url: string }>;
  hasPictures?: boolean;
}

export interface SocialCommentReport {
  platform: SocialPlatform;
  contentId: string;
  commentId?: string;
  rootCommentId?: string;
  authorId: string;
  rawUid?: string;
  text?: string;
  nickname?: string;
  sign?: string;
  follower?: number;
  hasPictures?: boolean;
  isAuthor?: boolean;
  category: CommentBlockCategory;
}

export interface ProfileCommentReport {
  platform: ProfilePlatform;
  authorId: string;
  category: CommentBlockCategory;
  nickname?: string;
  sign?: string;
  level?: number;
  follower?: number;
  recentWorks?: string[];
}

export interface CommentReportResponse {
  shared: boolean;
  reason?: 'already_shared' | 'bili_official' | 'quorum' | 'llm' | 'quorum_pending' | 'whitelisted' | 'not_official_ai' | 'unavailable';
  whitelistReason?: CommentWhitelistReason;
  category?: CommentBlockCategory;
}

interface WorkerResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  aiScriptLabel?: boolean;
  parts?: Record<string, unknown>;
  aiScriptLabelParts?: Record<string, { isAiScript: boolean }>;
}

/** 用低优先级备用节点的批量结果补齐高优先级节点缺失的字段，不覆盖已有数据。 */
export function mergeBatchFallback(
  primary: Record<string, RemoteBatchItem>,
  fallback: Record<string, RemoteBatchItem>,
): Record<string, RemoteBatchItem> {
  const combined: Record<string, RemoteBatchItem> = { ...fallback, ...primary };
  for (const [bvid, item] of Object.entries(primary)) {
    const backup = fallback[bvid];
    combined[bvid] = {
      ad: item.ad ?? backup?.ad ?? null,
      aiScript: item.aiScript ?? backup?.aiScript ?? null,
      aiScriptLabel: item.aiScriptLabel ?? backup?.aiScriptLabel,
    };
  }
  return combined;
}

/** 按主用到备用的顺序查询，返回第一个非 null 命中结果并立即停止。 */
export async function queryOrderedOrigins<T>(
  origins: string[],
  fetcher: (origin: string) => Promise<T | null>,
): Promise<T | null> {
  for (const origin of origins) {
    const hit = await fetcher(origin);
    if (hit !== null) return hit;
  }
  return null;
}

/** 并行向全部已配置后端发起上传请求，互不阻塞。 */
export async function fanOutOrigins<T>(
  origins: string[],
  sender: (origin: string) => Promise<T>,
): Promise<T[]> {
  return Promise.all(origins.map(origin => sender(origin)));
}

/** 批量回退查询：先查主用，仅对仍缺广告或文案记录的视频依次向备用节点补查。 */
export async function fetchBatchWithFallback(
  origins: string[],
  bvids: string[],
  fetcher: (origin: string, batch: string[]) => Promise<Record<string, RemoteBatchItem> | null>,
): Promise<Record<string, RemoteBatchItem> | null> {
  let combined: Record<string, RemoteBatchItem> = {};
  let hasSuccess = false;
  let missing = [...bvids];

  for (const origin of origins) {
    if (missing.length === 0) break;
    const batch = await fetcher(origin, missing);
    if (!batch) continue;
    hasSuccess = true;
    combined = mergeBatchFallback(combined, batch);
    missing = bvids.filter((bvid) => {
      const item = combined[bvid];
      return !item?.ad || (!item.aiScript && typeof item.aiScriptLabel !== 'boolean');
    });
  }

  return hasSuccess ? combined : null;
}

export class CloudCacheService {
  /** 优先读取主用节点的共享屏蔽名单；主用失败或为空时依次回退备用节点。 */
  static async fetchAiCommentBlocklist(): Promise<string[] | null> {
    const origins = await loadCloudCacheOrigins();
    let emptyFallback: string[] | null = null;
    for (const origin of origins) {
      const result = await this.fetchOrigin(origin, '/api/ai-comment-blocklist', 'GET');
      if (!result?.success) continue;
      const data = result.data as { uids?: unknown } | undefined;
      if (!Array.isArray(data?.uids) || !data.uids.every(uid => typeof uid === 'string')) continue;
      if (data.uids.length > 0) return data.uids;
      emptyFallback = [];
    }
    return emptyFallback;
  }

  /** 将分类举报评论并行提交给全部已配置后端复核，白名单保护响应具有最高优先级。 */
  static async reportAiComment(report: AiCommentReport): Promise<CommentReportResponse | null> {
    const origins = await loadCloudCacheOrigins();
    const results = await fanOutOrigins(origins, async (origin): Promise<CommentReportResponse | null> => {
      const result = await this.fetchOrigin(origin, '/api/ai-comment-blocklist', 'POST', { ...report });
      const data = result?.data as Partial<CommentReportResponse> | undefined;
      if (typeof data?.shared !== 'boolean') return null;
      return {
        shared: data.shared,
        reason: data.reason,
        whitelistReason: data.whitelistReason,
        category: data.category,
      };
    });
    const whitelisted = results.find(item => item?.reason === 'whitelisted');
    if (whitelisted) return whitelisted;
    const shared = results.find(item => item?.shared === true);
    if (shared) return shared;
    const rejected = results.find(item => item?.shared === false);
    return rejected ?? null;
  }

  /** 将前端低频巡检命中的官方 AI 账号 UID 上报给后端独立复核并同步到共享名单。 */
  static async reportOfficialAiAccount(uid: string): Promise<CommentReportResponse | null> {
    const origins = await loadCloudCacheOrigins();
    const results = await fanOutOrigins(origins, async (origin): Promise<CommentReportResponse | null> => {
      const result = await this.fetchOrigin(origin, '/api/ai-comment-blocklist/official', 'POST', { uid });
      const data = result?.data as Partial<CommentReportResponse> | undefined;
      if (typeof data?.shared !== 'boolean') return null;
      return {
        shared: data.shared,
        reason: data.reason,
        whitelistReason: data.whitelistReason,
        category: data.category,
      };
    });
    const shared = results.find(item => item?.shared === true);
    if (shared) return shared;
    const whitelisted = results.find(item => item?.reason === 'whitelisted');
    if (whitelisted) return whitelisted;
    return results.find(item => item !== null) ?? null;
  }

  /** 按主备顺序拉取小红书或抖音的共享评论屏蔽名单（后端未启用多平台接口时静默返回 unsupported）。 */
  static async fetchSocialCommentBlocklist(platform: SocialPlatform): Promise<{
    authors: string[] | null;
    unsupported: boolean;
  }> {
    const origins = await loadCloudCacheOrigins();
    const path = `/api/ai-comment-blocklist/${platform}`;
    let emptyFallback: string[] | null = null;
    let notFoundCount = 0;
    for (const origin of origins) {
      const outcome = await this.fetchOriginDetailed(origin, path, 'GET');
      if (outcome.status === 404) {
        notFoundCount += 1;
        continue;
      }
      const result = outcome.response;
      if (!result?.success) continue;
      const data = result.data as { authors?: unknown; uids?: unknown } | undefined;
      const list = Array.isArray(data?.authors) ? data.authors : data?.uids;
      if (!Array.isArray(list) || !list.every(id => typeof id === 'string')) continue;
      if (list.length > 0) return { authors: list, unsupported: false };
      emptyFallback = [];
    }
    return {
      authors: emptyFallback,
      unsupported: origins.length > 0 && notFoundCount === origins.length,
    };
  }

  /** 将小红书或抖音的分类评论举报并行提交至全部已配置后端（后端未启用时静默跳过）。 */
  static async reportSocialComment(report: SocialCommentReport): Promise<CommentReportResponse | null> {
    const origins = await loadCloudCacheOrigins();
    const path = `/api/ai-comment-blocklist/${report.platform}`;
    const results = await fanOutOrigins(origins, async (origin): Promise<CommentReportResponse | null> => {
      const { response: result } = await this.fetchOriginDetailed(origin, path, 'POST', { ...report });
      const data = result?.data as Partial<CommentReportResponse> | undefined;
      if (typeof data?.shared !== 'boolean') return null;
      return {
        shared: data.shared,
        reason: data.reason,
        whitelistReason: data.whitelistReason,
        category: data.category,
      };
    });
    const whitelisted = results.find(item => item?.reason === 'whitelisted');
    if (whitelisted) return whitelisted;
    const shared = results.find(item => item?.shared === true);
    if (shared) return shared;
    const rejected = results.find(item => item?.shared === false);
    return rejected ?? null;
  }

  /** 将三平台个人主页画像举报并行提交至全部已配置后端复核。 */
  static async reportProfile(report: ProfileCommentReport): Promise<CommentReportResponse | null> {
    const origins = await loadCloudCacheOrigins();
    const results = await fanOutOrigins(origins, async (origin): Promise<CommentReportResponse | null> => {
      const { response: result } = await this.fetchOriginDetailed(
        origin,
        '/api/ai-comment-blocklist/profile',
        'POST',
        { ...report },
      );
      const data = result?.data as Partial<CommentReportResponse> | undefined;
      if (typeof data?.shared !== 'boolean') return null;
      return {
        shared: data.shared,
        reason: data.reason,
        whitelistReason: data.whitelistReason,
        category: data.category,
      };
    });
    const whitelisted = results.find(item => item?.reason === 'whitelisted');
    if (whitelisted) return whitelisted;
    const shared = results.find(item => item?.shared === true);
    if (shared) return shared;
    const rejected = results.find(item => item?.shared === false);
    return rejected ?? null;
  }

  /** 通过扩展后台向指定共享后端发送签名请求，遇到 404 静默缓存路由能力避免重复调用与控制台刷屏。 */
  private static async fetchOriginDetailed(
    origin: string,
    path: string,
    method: 'GET' | 'POST',
    body?: Record<string, unknown>,
    writeOrderKey?: string,
  ): Promise<{ response: WorkerResponse | null; status?: number }> {
    if (isRouteUnsupported(origin, path)) {
      return { response: null, status: 404 };
    }
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'CLOUD_CACHE_REQUEST',
        payload: {
          origin,
          path,
          method,
          body,
          writeOrderKey,
        },
      });

      if (!response?.success) {
        const status = typeof response?.status === 'number' ? response.status : undefined;
        if (status === 404) {
          markRouteUnsupported(origin, path);
        } else {
          console.warn(`【VideoAIGuard】[CloudCache] 请求失败 (${origin}):`, response?.error);
        }
        return { response: null, status };
      }

      return { response: response.data as WorkerResponse, status: 200 };
    } catch (error) {
      console.warn(`【VideoAIGuard】[CloudCache] 请求异常 (${origin}):`, error);
      return { response: null };
    }
  }

  /** 通过扩展后台向指定共享后端发送签名请求。 */
  private static async fetchOrigin(
    origin: string,
    path: string,
    method: 'GET' | 'POST',
    body?: Record<string, unknown>,
    writeOrderKey?: string,
  ): Promise<WorkerResponse | null> {
    const { response } = await this.fetchOriginDetailed(origin, path, method, body, writeOrderKey);
    return response;
  }

  /** 默认并行上传至全部已配置后端，至少一个节点成功即返回 true。 */
  private static async saveRecordToAll(
    path: string,
    body: Record<string, unknown>,
    writeOrderKey?: string,
  ): Promise<boolean> {
    const origins = await loadCloudCacheOrigins();
    const results = await fanOutOrigins(origins, async (origin) => {
      const result = await this.fetchOrigin(origin, path, 'POST', body, writeOrderKey);
      return result?.success === true;
    });
    return results.some(Boolean);
  }

  /** 按主用→备用顺序查询广告缓存，命中当前分 P 即立刻返回。 */
  static async fetchRemoteCache(bvid: string, cid: string) {
    const origins = await loadCloudCacheOrigins();
    let legacy: RemoteAdRecord | undefined;
    const path = `/api/cache/${encodeURIComponent(bvid)}?parts=1`;
    const matchedPart = await queryOrderedOrigins(origins, async (origin) => {
      const result = await this.fetchOrigin(origin, path, 'GET');
      if (!result?.success) return null;
      const record = result.data as RemoteAdRecord | null;
      if (!legacy && record?.bvid === bvid && Array.isArray(record.adTimeRanges)) {
        legacy = record;
      }
      const part = result.parts?.[cid] as RemoteAdRecord | undefined;
      return part ?? null;
    });
    return { part: matchedPart ?? undefined, legacy };
  }

  /**
   * 保存检测结果到全部已配置共享后端
   *
   * @param part 当前分 P
   * @param record 检测结果记录（accuracy 字段由调用方决定）
   */
  static async saveRemoteCache(
    { bvid, cid, page }: VideoPart,
    record: Omit<RemoteAdRecord, 'bvid'>
  ): Promise<boolean> {
    const body: Record<string, unknown> = {
      ...record,
      bvid,
      cid,
      page,
      clientVersion: getClientVersion(),
    };

    console.log(`【VideoAIGuard】[CloudCache] 保存: ${bvid}, 来源: ${body.source}, accuracy: ${body.accuracy}`);

    return this.saveRecordToAll('/api/cache/part', body);
  }

  /**
   * 批量查询广告与 AI 感评分（首页卡片标注用）。
   * 优先查主用节点，仅将缺失视频依次回退至备用节点补全。
   */
  static async fetchRemoteBatch(bvids: string[]): Promise<Record<string, RemoteBatchItem> | null> {
    if (!bvids.length) return null;
    const requested = bvids.slice(0, 30);
    const origins = await loadCloudCacheOrigins();
    const combined = await fetchBatchWithFallback(origins, requested, async (origin, batch) => {
      const result = await this.fetchOrigin(origin, '/api/batch', 'POST', { bvids: batch });
      return result?.success ? result.data as Record<string, RemoteBatchItem> : null;
    });
    if (!combined) {
      console.log('【VideoAIGuard】[CloudCache] 批量查询未命中或失败');
      return null;
    }
    return combined;
  }

  /** 按主用→备用顺序查询 AI 文案评分/标注，人工标注优先，整视频旧记录仅对应 P1。 */
  static async fetchRemoteAIScript({ bvid, cid, page }: VideoPart): Promise<RemoteAiScriptResult | null> {
    const origins = await loadCloudCacheOrigins();
    const path = `/api/ai-script/${encodeURIComponent(bvid)}?parts=1`;
    const isCurrentScore = (item: unknown): item is RemoteAiScriptRecord => {
      const score = item as RemoteAiScriptRecord | null;
      return Boolean(score && score.bvid === bvid && typeof score.aiScore === 'number'
        && score.criteriaVersion === AI_SCRIPT_CRITERIA_VERSION);
    };

    return queryOrderedOrigins(origins, async (origin) => {
      const result = await this.fetchOrigin(origin, path, 'GET');
      if (!result?.success) return null;

      const partLabel = result.aiScriptLabelParts?.[cid]?.isAiScript;
      if (typeof partLabel === 'boolean') return { source: 'user', isAiScript: partLabel };

      const partScore = result.parts?.[cid];
      if (isCurrentScore(partScore)) return { source: 'ai', record: partScore, matchedPart: true };

      if (page === 1) {
        if (typeof result.aiScriptLabel === 'boolean') return { source: 'user', isAiScript: result.aiScriptLabel };
        if (isCurrentScore(result.data)) return { source: 'ai', record: result.data, matchedPart: false };
      }
      return null;
    });
  }

  /** 将人工文案标注并行上传至全部已配置后端。 */
  static async saveRemoteAIScriptLabel({ bvid, cid, page }: VideoPart, isAiScript: boolean): Promise<boolean> {
    return this.saveRecordToAll(
      '/api/ai-script-label/part', { bvid, cid, page, isAiScript }, `${bvid}:${cid}`,
    );
  }

  /** 将 AI 文案评分并行上传至全部已配置后端。 */
  static async saveRemoteAIScript(
    { bvid, cid, page }: VideoPart,
    record: Omit<RemoteAiScriptRecord, 'bvid' | 'version'>
  ): Promise<boolean> {
    return this.saveRecordToAll(
      '/api/ai-script/part',
      { ...record, bvid, cid, page, clientVersion: getClientVersion() }
    );
  }
}
