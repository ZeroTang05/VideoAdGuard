import { RemoteAdRecord, RemoteAiScriptRecord } from '../types/cloud-cache';
import { AI_SCRIPT_CRITERIA_VERSION } from './prompt';
import type { VideoPart } from './bilibili';

/** 首页批量查询返回的单视频数据 */
export interface RemoteBatchItem {
  ad: RemoteAdRecord | null;
  aiScript: RemoteAiScriptRecord | null;
  aiScriptLabel?: boolean;
}

/** 合并当前库与历史库的批量结果，保留当前库已有的记录和人工标注。 */
export function mergeBatchResults(
  current: Record<string, RemoteBatchItem>, history: Record<string, RemoteBatchItem>,
): Record<string, RemoteBatchItem> {
  const combined = { ...history, ...current };
  for (const [bvid, item] of Object.entries(current)) {
    const old = history[bvid];
    combined[bvid] = {
      ad: item.ad ?? old?.ad ?? null,
      aiScript: item.aiScript ?? old?.aiScript ?? null,
      aiScriptLabel: item.aiScriptLabel ?? old?.aiScriptLabel,
    };
  }
  return combined;
}

export type RemoteAiScriptResult =
  | { source: 'user'; isAiScript: boolean }
  | { source: 'ai'; record: RemoteAiScriptRecord; matchedPart: boolean };

const CLIENT_VERSION = '2.0.1';

export interface AiCommentReport {
  aid: string;
  replyId: string;
  uid: string;
  text: string;
  rootId?: string;
}

interface WorkerResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  aiScriptLabel?: boolean;
  parts?: Record<string, unknown>;
  aiScriptLabelParts?: Record<string, { isAiScript: boolean }>;
}

export class CloudCacheService {
  /** 共享名单在自建服务统一发布，读取结果只包含已达发布条件的 UID。 */
  static async fetchAiCommentBlocklist(): Promise<string[] | null> {
    const result = await this.fetchWorker('/api/ai-comment-blocklist', 'GET');
    if (!result?.success) return null;
    const data = result.data as { uids?: unknown } | undefined;
    return Array.isArray(data?.uids) && data.uids.every(uid => typeof uid === 'string') ? data.uids : null;
  }

  /** 提交单条原评论的身份与原文，由后端复核。 */
  static async reportAiComment(report: AiCommentReport): Promise<boolean | null> {
    const result = await this.fetchWorker('/api/ai-comment-blocklist', 'POST', { ...report });
    const data = result?.data as { shared?: unknown } | undefined;
    return typeof data?.shared === 'boolean' ? data.shared : null;
  }

  /** 通过扩展后台向固定网关发送签名请求。 */
  private static async fetchWorker(
    path: string,
    method: 'GET' | 'POST',
    body?: Record<string, unknown>,
    writeOrderKey?: string,
  ): Promise<WorkerResponse | null> {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'CLOUD_CACHE_REQUEST',
        payload: {
          path,
          method,
          body,
          writeOrderKey,
        },
      });

      if (!response?.success) {
        console.warn('【VideoAIGuard】[CloudCache] 请求失败:', response?.error);
        return null;
      }

      return response.data as WorkerResponse;
    } catch (error) {
      console.warn('【VideoAIGuard】[CloudCache] 请求异常:', error);
      return null;
    }
  }

  /** 顺序读取当前记录和历史归档，返回第一个命中的响应。 */
  private static async fetchFirstHit(
    path: string,
    isHit: (response: WorkerResponse) => boolean,
    { selfHostedOnly = false }: {
      selfHostedOnly?: boolean;
    } = {}
  ): Promise<WorkerResponse | null> {
    const paths = selfHostedOnly ? [path] : [path, path.replace('/api/', '/api/archive/')];
    for (const endpoint of paths) {
      const result = await this.fetchWorker(endpoint, 'GET');
      if (!result?.success) continue;
      if (isHit(result)) return result;
    }
    return null;
  }

  /** 写入自建服务，Worker 保存已有记录供历史读取。 */
  private static async saveRecord(
    path: string, body: Record<string, unknown>, writeOrderKey?: string,
  ): Promise<boolean> {
    const result = await this.fetchWorker(path, 'POST', body, writeOrderKey);
    return result?.success === true;
  }

  /** 先查自建缓存，未命中当前分 P 时查询归档。 */
  static async fetchRemoteCache(bvid: string, cid: string) {
    let legacy: RemoteAdRecord | undefined;
    const path = `/api/cache/${encodeURIComponent(bvid)}?parts=1`;
    const result = await this.fetchFirstHit(path, ({ data, parts }) => {
      const record = data as RemoteAdRecord | null;
      if (!legacy && record?.bvid === bvid && Array.isArray(record.adTimeRanges)) legacy = record;
      return Boolean(parts?.[cid]);
    });
    return { part: result?.parts?.[cid] as RemoteAdRecord | undefined, legacy };
  }

  /**
   * 保存检测结果到共享缓存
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
      clientVersion: CLIENT_VERSION,
    };

    console.log(`【VideoAIGuard】[CloudCache] 保存: ${bvid}, 来源: ${body.source}, accuracy: ${body.accuracy}`);

    return this.saveRecord('/api/cache/part', body);
  }

  /**
   * 批量查询广告与 AI 感评分（首页卡片标注用）。
   * 服务端单次上限 30 个，超出部分由调用方分批。
   */
  static async fetchRemoteBatch(bvids: string[]): Promise<Record<string, RemoteBatchItem> | null> {
    if (!bvids.length) return null;
    const requested = bvids.slice(0, 30);
    const result = await this.fetchWorker('/api/batch', 'POST', { bvids: requested });
    const current = result?.success ? result.data as Record<string, RemoteBatchItem> | undefined : undefined;
    // 按视频补齐缺少的广告或文案记录，当前人工标注优先保留。
    const missing = requested.filter(bvid => {
      const item = current?.[bvid];
      return !item?.ad || (!item.aiScript && typeof item.aiScriptLabel !== 'boolean');
    });
    if (current && !missing.length) return current;

    const archived = await this.fetchWorker('/api/archive/batch', 'POST', { bvids: missing });
    const history = archived?.success ? archived.data as Record<string, RemoteBatchItem> | undefined : undefined;
    if (!current && !history) {
      console.log('【VideoAIGuard】[CloudCache] 批量查询未命中或失败');
      return null;
    }
    return mergeBatchResults(current ?? {}, history ?? {});
  }

  /** 人工标注优先，历史 BV 评分只对应 P1。 */
  static async fetchRemoteAIScript({ bvid, cid, page }: VideoPart, hasLocalScore: boolean): Promise<RemoteAiScriptResult | null> {
    let matched: RemoteAiScriptResult | undefined;
    let legacy: RemoteAiScriptResult | undefined;
    const isCurrentScore = (item: unknown): item is RemoteAiScriptRecord => {
      const score = item as RemoteAiScriptRecord | null;
      return Boolean(score && score.bvid === bvid && typeof score.aiScore === 'number'
        && score.criteriaVersion === AI_SCRIPT_CRITERIA_VERSION);
    };
    await this.fetchFirstHit(
      `/api/ai-script/${encodeURIComponent(bvid)}?parts=1`,
      ({ data, parts, aiScriptLabel, aiScriptLabelParts }) => {
        const label = aiScriptLabelParts?.[cid]?.isAiScript;
        if (typeof label === 'boolean') {
          matched = { source: 'user', isAiScript: label };
          return true;
        }
        const score = parts?.[cid];
        if (!matched && isCurrentScore(score)) matched = { source: 'ai', record: score, matchedPart: true };
        if (page === 1 && legacy?.source !== 'user') {
          if (typeof aiScriptLabel === 'boolean') legacy = { source: 'user', isAiScript: aiScriptLabel };
          else if (!legacy && !score && isCurrentScore(data)) legacy = { source: 'ai', record: data, matchedPart: false };
        }
        return false;
      },
      { selfHostedOnly: hasLocalScore }
    );
    if (matched?.source !== 'user' && legacy?.source === 'user') return legacy;
    return matched ?? legacy ?? null;
  }

  /** 同一分 P 的人工标注以最后一次保存为准。 */
  static async saveRemoteAIScriptLabel({ bvid, cid, page }: VideoPart, isAiScript: boolean): Promise<boolean> {
    return this.saveRecord(
      '/api/ai-script-label/part', { bvid, cid, page, isAiScript }, `${bvid}:${cid}`,
    );
  }

  static async saveRemoteAIScript(
    { bvid, cid, page }: VideoPart,
    record: Omit<RemoteAiScriptRecord, 'bvid' | 'version'>
  ): Promise<boolean> {
    return this.saveRecord(
      '/api/ai-script/part',
      { ...record, bvid, cid, page, clientVersion: CLIENT_VERSION }
    );
  }
}
