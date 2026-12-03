/** Cloudflare 公共缓存接口，兼容旧插件的广告和 AI 文案读写。 */
import { AI_SCRIPT_LABEL_PREFIX, isValidCid, mergePartCache, type PartCache, readLabelCache, selectVideoRecord } from '../../server/src/part-cache';
import {
  type AdRecord, type AiScriptRecord, DATA_VERSION, isValidBvid,
  MAX_BATCH_BVIDS, MAX_BODY_SIZE, validateAiScriptBody, validateSaveBody,
} from '../../server/src/validate';

export interface Env {
  VIDEO_AD_GUARD_KV: KVNamespace;
}

const AI_SCRIPT_KV_PREFIX = 'ai:';
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Client-Version',
};

export function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS_HEADERS, ...extraHeaders },
  });
}

export function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ success: false, error: message }, status);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    const url = new URL(request.url);

    // GET /api/cache/:bvid
    const cacheMatch = url.pathname.match(/^\/api\/cache\/(?<bvid>.+)$/);
    if (request.method === 'GET' && cacheMatch?.groups?.bvid) {
      const bvid = cacheMatch.groups.bvid;

      if (!isValidBvid(bvid)) {
        return errorResponse('无效的 BV 号格式', 400);
      }

      const value = await env.VIDEO_AD_GUARD_KV.get(bvid);
      if (!value) {
        return jsonResponse({ success: true, data: null, exists: false });
      }

      try {
        const cache = JSON.parse(value) as PartCache<AdRecord>;
        const record = selectVideoRecord(cache);
        const data = record?.accuracy === 'accurate' ? record : null;
        return jsonResponse({
          success: true, data, exists: data !== null,
          parts: url.searchParams.get('parts') === '1' ? cache.parts : undefined,
        });
      } catch {
        return errorResponse('缓存数据格式错误', 500);
      }
    }

    // POST /api/cache
    if (request.method === 'POST' && ['/api/cache', '/api/cache/part'].includes(url.pathname)) {
      const contentLength = request.headers.get('content-length');
      if (contentLength && parseInt(contentLength, 10) > MAX_BODY_SIZE) {
        return errorResponse('请求体过大', 400);
      }

      let body: Record<string, unknown>;
      try {
        body = await request.json() as Record<string, unknown>;
      } catch {
        return errorResponse('请求体必须是 JSON', 400);
      }

      const cid = url.pathname.endsWith('/part') ? body?.cid : undefined;
      const validated = validateSaveBody(body ?? {});
      if (!validated || (url.pathname.endsWith('/part') && !isValidCid(cid))) {
        return errorResponse('数据格式非法或字段超限', 400);
      }

      const existingValue = await env.VIDEO_AD_GUARD_KV.get(validated.bvid);
      const cache = mergePartCache<AdRecord>(
        existingValue === null ? {} : JSON.parse(existingValue),
        { ...validated, version: DATA_VERSION },
        isValidCid(cid) ? cid : undefined,
        body.page === 1,
      );
      await env.VIDEO_AD_GUARD_KV.put(
        validated.bvid,
        JSON.stringify(cache)
      );

      return jsonResponse({ success: true, data: { bvid: validated.bvid, cid, accuracy: validated.accuracy } });
    }

    // GET /api/ai-script/:bvid
    const aiScriptMatch = url.pathname.match(/^\/api\/ai-script\/(?<bvid>.+)$/);
    if (request.method === 'GET' && aiScriptMatch?.groups?.bvid) {
      const bvid = aiScriptMatch.groups.bvid;

      if (!isValidBvid(bvid)) {
        return errorResponse('无效的 BV 号格式', 400);
      }

      try {
        const [value, labelValue] = await Promise.all([
          env.VIDEO_AD_GUARD_KV.get(AI_SCRIPT_KV_PREFIX + bvid),
          env.VIDEO_AD_GUARD_KV.get(AI_SCRIPT_LABEL_PREFIX + bvid),
        ]);
        const cache: PartCache<AiScriptRecord> = value === null ? {} : JSON.parse(value);
        const labels = readLabelCache(labelValue);
        const data = selectVideoRecord(cache);
        const includeParts = url.searchParams.get('parts') === '1';
        return jsonResponse({
          success: true, data, exists: data !== null, aiScriptLabel: labels.isAiScript,
          parts: includeParts ? cache.parts : undefined,
          aiScriptLabelParts: includeParts ? labels.parts : undefined,
        });
      } catch {
        return errorResponse('缓存数据格式错误', 500);
      }
    }

    // POST /api/ai-script
    if (request.method === 'POST' && [
      '/api/ai-script', '/api/ai-script/part', '/api/ai-script-label', '/api/ai-script-label/part',
    ].includes(url.pathname)) {
      const isLabel = url.pathname.startsWith('/api/ai-script-label');
      const contentLength = request.headers.get('content-length');
      if (contentLength && parseInt(contentLength, 10) > MAX_BODY_SIZE) {
        return errorResponse('请求体过大', 400);
      }

      let body: Record<string, unknown>;
      try {
        body = await request.json() as Record<string, unknown>;
      } catch {
        return errorResponse('请求体必须是 JSON', 400);
      }

      const cid = url.pathname.endsWith('/part') ? body?.cid : undefined;
      if (url.pathname.endsWith('/part') && !isValidCid(cid)) {
        return errorResponse('数据格式非法或字段超限', 400);
      }
      const partCid = isValidCid(cid) ? cid : undefined;
      if (isLabel) {
        const { bvid, isAiScript, page } = body ?? {};
        if (!isValidBvid(bvid) || typeof isAiScript !== 'boolean') {
          return errorResponse('标注数据格式错误', 400);
        }
        const key = AI_SCRIPT_LABEL_PREFIX + bvid;
        const labels = readLabelCache(await env.VIDEO_AD_GUARD_KV.get(key));
        const cache = mergePartCache(labels, { isAiScript }, partCid, page === 1);
        await env.VIDEO_AD_GUARD_KV.put(key, JSON.stringify(cache.parts ? cache : isAiScript));
        return jsonResponse({ success: true, data: { bvid, cid, isAiScript } });
      }

      const validated = validateAiScriptBody(body ?? {});
      if (!validated) return errorResponse('数据格式非法或字段超限', 400);
      const key = AI_SCRIPT_KV_PREFIX + validated.bvid;
      const value = await env.VIDEO_AD_GUARD_KV.get(key);
      const cache = mergePartCache<AiScriptRecord>(
        value === null ? {} : JSON.parse(value),
        { ...validated, version: DATA_VERSION },
        partCid,
        body.page === 1,
      );

      await env.VIDEO_AD_GUARD_KV.put(
        key,
        JSON.stringify(cache)
      );

      return jsonResponse({ success: true, data: { bvid: validated.bvid, cid } });
    }

    // POST /api/batch - 批量查询广告与 AI 文案检测结果（首页卡片标注用）
    if (request.method === 'POST' && url.pathname === '/api/batch') {
      let body: Record<string, unknown>;
      try {
        body = await request.json() as Record<string, unknown>;
      } catch {
        return errorResponse('请求体必须是 JSON', 400);
      }

      const rawBvids = body.bvids;
      if (!Array.isArray(rawBvids) || rawBvids.length === 0 || rawBvids.length > MAX_BATCH_BVIDS) {
        return errorResponse(`bvids 必须是 1~${MAX_BATCH_BVIDS} 个 BV 号数组`, 400);
      }

      // 去重并校验，非法条目直接拒绝
      const bvids = [...new Set(rawBvids as unknown[])] as string[];
      if (bvids.some((bvid) => !isValidBvid(bvid))) {
        return errorResponse('包含非法的 BV 号', 400);
      }

      const data: Record<string, { ad: AdRecord | null; aiScript: AiScriptRecord | null; aiScriptLabel?: boolean }> = {};
      await Promise.all(bvids.map(async (bvid) => {
        const [adValue, aiValue, labelValue] = await Promise.all([
          env.VIDEO_AD_GUARD_KV.get(bvid),
          env.VIDEO_AD_GUARD_KV.get(AI_SCRIPT_KV_PREFIX + bvid),
          env.VIDEO_AD_GUARD_KV.get(AI_SCRIPT_LABEL_PREFIX + bvid),
        ]);

        let ad: AdRecord | null = null;
        if (adValue) {
          try {
            const record = selectVideoRecord(JSON.parse(adValue) as PartCache<AdRecord>, true);
            if (record?.accuracy === 'accurate') ad = record;
          } catch { /* 损坏记录按无数据处理 */ }
        }

        let aiScript: AiScriptRecord | null = null;
        if (aiValue) {
          try {
            aiScript = selectVideoRecord(JSON.parse(aiValue) as PartCache<AiScriptRecord>, true);
          } catch { /* 损坏记录按无数据处理 */ }
        }

        const labels = readLabelCache(labelValue);
        const firstLabel = labels.firstCid ? labels.parts?.[labels.firstCid]?.isAiScript : undefined;
        data[bvid] = { ad, aiScript, aiScriptLabel: firstLabel ?? labels.isAiScript };
      }));

      return jsonResponse({ success: true, data });
    }

    return errorResponse('未找到接口', 404);
  },
};
