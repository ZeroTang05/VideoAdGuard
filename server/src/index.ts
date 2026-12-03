/**
 * VideoAdGuard 自建缓存服务：提供共享缓存及人工文案标注。
 * 扩展的所有共享请求从这里鉴权，旧 Worker 缓存只通过归档读取入口访问。
 *
 * 路由：
 *   GET  /api/cache/:bvid    - 查询广告缓存（仅返回 accurate 记录）
 *   POST /api/cache          - 保存/更新广告缓存
 *   GET  /api/ai-script/:bvid - 查询 AI 感评分
 *   POST /api/ai-script       - 保存/更新 AI 感评分
 *   POST /api/ai-script-label - 保存/覆盖人工文案标注
 *   POST /api/batch           - 批量查询（首页卡片标注）
 *   GET  /                    - 健康检查（部署探活用）
 */

import express from 'express';
import { AI_SCRIPT_KV_PREFIX, kvGet, kvPut, initDb, listSharedAiCommentUids } from './db';
import { apiError, enrollment, protectedApi } from './api-access';
import { postCommentReview } from './comment-review';
import { maybeCleanupRateLimit, checkRateLimit, RATE_LIMITS } from './rateLimit';
import { AI_SCRIPT_LABEL_PREFIX, isValidCid, mergePartCache, PartCache, readLabelCache, selectVideoRecord } from './part-cache';
import {
  AdRecord,
  AiScriptRecord,
  DATA_VERSION,
  MAX_BATCH_BVIDS,
  isValidBvid,
  validateAiScriptBody,
  validateSaveBody,
} from './validate';

const app = express();
const PORT = Number(process.env.PORT) || 8787;
const BIND_ADDRESS = process.env.CACHE_BIND_ADDRESS || undefined;

// 只信任运维明确配置的反代地址。反代必须覆盖客户端提交的代理头。
if (process.env.CACHE_TRUST_PROXY) app.set('trust proxy', process.env.CACHE_TRUST_PROXY);
app.disable('x-powered-by');
app.use(['/auth', '/api'], (req, res, next) => {
  if (process.env.NODE_ENV === 'production' && !req.secure) return apiError(res, 426, '共享服务需要 HTTPS');
  next();
});
app.use('/auth', enrollment);
app.use('/api', protectedApi);
app.get('/api/session', (_req, res) => {
  res.json({ success: true });
});

function errorResponse(res: express.Response, message: string, status = 400): void {
  res.status(status).json({ success: false, error: message });
}

// 健康检查
app.get('/', (_req, res) => {
  res.json({ success: true, data: { service: 'videoadguard-cache-server', version: DATA_VERSION } });
});

// GET /api/cache/:bvid
app.get('/api/cache/:bvid', (req, res) => {
  maybeCleanupRateLimit();
  const { bvid } = req.params;
  if (!isValidBvid(bvid)) {
    return errorResponse(res, '无效的 BV 号格式', 400);
  }
  if (!checkRateLimit(`get:${req.ip}`, RATE_LIMITS.getCache)) {
    return errorResponse(res, '请求过于频繁', 429);
  }

  const value = kvGet(bvid);
  if (!value) {
    return res.json({ success: true, data: null, exists: false });
  }
  try {
    const cache = JSON.parse(value) as PartCache<AdRecord>;
    const record = selectVideoRecord(cache);
    const data = record?.accuracy === 'accurate' ? record : null;
    return res.json({ success: true, data, exists: data !== null, parts: req.query.parts === '1' ? cache.parts : undefined });
  } catch {
    return errorResponse(res, '缓存数据格式错误', 500);
  }
});

// POST /api/cache：与 Worker 一致，已有记录合并覆盖
app.post(['/api/cache', '/api/cache/part'], (req, res) => {
  maybeCleanupRateLimit();
  if (!checkRateLimit(`save:${req.ip}`, RATE_LIMITS.saveCache)) {
    return errorResponse(res, '请求过于频繁', 429);
  }

  const cid: unknown = req.path.endsWith('/part') ? req.body?.cid : undefined;
  const validated = validateSaveBody(req.body ?? {});
  if (!validated || (req.path.endsWith('/part') && !isValidCid(cid))) {
    return errorResponse(res, '数据格式非法或字段超限', 400);
  }

  const existingValue = kvGet(validated.bvid);
  const cache = mergePartCache<AdRecord>(
    existingValue === null ? {} : JSON.parse(existingValue),
    { ...validated, version: DATA_VERSION },
    isValidCid(cid) ? cid : undefined,
    req.body.page === 1,
  );
  kvPut(validated.bvid, JSON.stringify(cache));
  res.json({ success: true, data: { bvid: validated.bvid, cid, accuracy: validated.accuracy } });
});

// GET /api/ai-script/:bvid
app.get('/api/ai-script/:bvid', (req, res) => {
  maybeCleanupRateLimit();
  const { bvid } = req.params;
  if (!isValidBvid(bvid)) {
    return errorResponse(res, '无效的 BV 号格式', 400);
  }
  if (!checkRateLimit(`ai:get:${req.ip}`, RATE_LIMITS.getAiScript)) {
    return errorResponse(res, '请求过于频繁', 429);
  }

  try {
    const value = kvGet(AI_SCRIPT_KV_PREFIX + bvid);
    const cache: PartCache<AiScriptRecord> = value === null ? {} : JSON.parse(value);
    const labels = readLabelCache(kvGet(AI_SCRIPT_LABEL_PREFIX + bvid));
    const data = selectVideoRecord(cache);
    const includeParts = req.query.parts === '1';
    return res.json({
      success: true, data, exists: data !== null, aiScriptLabel: labels.isAiScript,
      parts: includeParts ? cache.parts : undefined,
      aiScriptLabelParts: includeParts ? labels.parts : undefined,
    });
  } catch {
    return errorResponse(res, '缓存数据格式错误', 500);
  }
});

// POST /api/ai-script：旧客户端写整条，新客户端更新当前分 P。
app.post(['/api/ai-script', '/api/ai-script/part'], (req, res) => {
  maybeCleanupRateLimit();
  if (!checkRateLimit(`ai:save:${req.ip}`, RATE_LIMITS.saveAiScript)) {
    return errorResponse(res, '请求过于频繁', 429);
  }

  const cid: unknown = req.path.endsWith('/part') ? req.body?.cid : undefined;
  const validated = validateAiScriptBody(req.body ?? {});
  if (!validated || (req.path.endsWith('/part') && !isValidCid(cid))) {
    return errorResponse(res, '数据格式非法或字段超限', 400);
  }

  const key = AI_SCRIPT_KV_PREFIX + validated.bvid;
  const value = kvGet(key);
  const cache = mergePartCache<AiScriptRecord>(
    value === null ? {} : JSON.parse(value),
    { ...validated, version: DATA_VERSION },
    isValidCid(cid) ? cid : undefined,
    req.body.page === 1,
  );
  kvPut(key, JSON.stringify(cache));
  res.json({ success: true, data: { bvid: validated.bvid, cid } });
});

// 每个分 P 只保留最后一次成功写入的人工标注。
app.post(['/api/ai-script-label', '/api/ai-script-label/part'], (req, res) => {
  maybeCleanupRateLimit();
  if (!checkRateLimit(`ai:label:${req.ip}`, RATE_LIMITS.saveAiScript)) {
    return errorResponse(res, '请求过于频繁', 429);
  }

  const { bvid, isAiScript, page } = req.body ?? {};
  const cid: unknown = req.path.endsWith('/part') ? req.body?.cid : undefined;
  if (!isValidBvid(bvid) || typeof isAiScript !== 'boolean' || (req.path.endsWith('/part') && !isValidCid(cid))) {
    return errorResponse(res, '标注数据格式错误', 400);
  }

  const key = AI_SCRIPT_LABEL_PREFIX + bvid;
  const cache = mergePartCache(readLabelCache(kvGet(key)), { isAiScript }, isValidCid(cid) ? cid : undefined, page === 1);
  kvPut(key, JSON.stringify(cache.parts ? cache : isAiScript));
  res.json({ success: true, data: { bvid, cid, isAiScript } });
});

// 客户端下载已发布的共享名单。
app.get('/api/ai-comment-blocklist', (req, res) => {
  maybeCleanupRateLimit();
  if (!checkRateLimit(`ai-comment:get:${req.ip}`, RATE_LIMITS.getAiCommentBlocklist)) {
    return errorResponse(res, '请求过于频繁', 429);
  }
  res.json({ success: true, data: { uids: listSharedAiCommentUids() } });
});

app.post('/api/ai-comment-blocklist', async (req, res) => {
  maybeCleanupRateLimit();
  if (!checkRateLimit(`ai-comment:save:${req.ip}`, RATE_LIMITS.saveAiCommentBlocklist)) {
    return errorResponse(res, '请求过于频繁', 429);
  }
  await postCommentReview(req, res);
});

// POST /api/batch：批量查询广告与 AI 感评分（首页卡片标注用）
app.post('/api/batch', (req, res) => {
  maybeCleanupRateLimit();
  if (!checkRateLimit(`batch:${req.ip}`, RATE_LIMITS.getBatch)) {
    return errorResponse(res, '请求过于频繁', 429);
  }

  const rawBvids = (req.body as Record<string, unknown>)?.bvids;
  if (!Array.isArray(rawBvids) || rawBvids.length === 0 || rawBvids.length > MAX_BATCH_BVIDS) {
    return errorResponse(res, `bvids 必须是 1~${MAX_BATCH_BVIDS} 个 BV 号数组`, 400);
  }

  const bvids = [...new Set(rawBvids)] as string[];
  if (bvids.some((bvid) => !isValidBvid(bvid))) {
    return errorResponse(res, '包含非法的 BV 号', 400);
  }

  const data: Record<string, { ad: AdRecord | null; aiScript: AiScriptRecord | null; aiScriptLabel?: boolean }> = {};
  for (const bvid of bvids) {
    let ad: AdRecord | null = null;
    const adValue = kvGet(bvid);
    if (adValue) {
      try {
        const record = selectVideoRecord(JSON.parse(adValue) as PartCache<AdRecord>, true);
        if (record?.accuracy === 'accurate') ad = record;
      } catch {
        // 损坏记录按无数据处理
      }
    }

    let aiScript: AiScriptRecord | null = null;
    const aiValue = kvGet(AI_SCRIPT_KV_PREFIX + bvid);
    if (aiValue) {
      try {
        aiScript = selectVideoRecord(JSON.parse(aiValue) as PartCache<AiScriptRecord>, true);
      } catch {
        // 损坏记录按无数据处理
      }
    }

    const labels = readLabelCache(kvGet(AI_SCRIPT_LABEL_PREFIX + bvid));
    const firstLabel = labels.firstCid ? labels.parts?.[labels.firstCid]?.isAiScript : undefined;
    data[bvid] = { ad, aiScript, aiScriptLabel: firstLabel ?? labels.isAiScript };
  }

  res.json({ success: true, data });
});

/** 通过公共 Worker 读取历史缓存，客户端请求仍由网关验签和限流。 */
app.use('/api/archive', async (req, res) => {
  const get = req.method === 'GET' && /^\/(?:cache|ai-script)\/BV1[0-9A-Za-z]{8,20}$/.test(req.path);
  const batch = req.method === 'POST' && req.path === '/batch';
  if (!get && !batch) return apiError(res, 404, '未找到归档接口');
  const url = new URL(`/api${req.path}`, process.env.CACHE_WORKER_ORIGIN || 'https://videoadguard-api.0100320.xyz');
  if (url.protocol !== 'https:') return apiError(res, 503, '归档服务需要 HTTPS');
  if (get && req.query.parts === '1') url.searchParams.set('parts', '1');
  if (batch) {
    const ids: unknown = req.body?.bvids;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_BATCH_BVIDS || ids.some(id => !isValidBvid(id))) {
      return apiError(res, 400, '无效的批量查询');
    }
  }
  try {
    const body = batch ? JSON.stringify({ bvids: req.body.bvids }) : '';
    const response = await fetch(url, {
      method: req.method,
      headers: { 'Content-Type': 'application/json' },
      body: batch ? body : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(3_000),
    });
    res.status(response.status).json(await response.json());
  } catch (error) {
    console.warn('归档读取失败', error instanceof Error ? error.message : '未知错误');
    apiError(res, 502, '归档读取暂不可用');
  }
});

// 404 兜底
app.use((_req, res) => {
  errorResponse(res, '未找到接口', 404);
});

app.use((error: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const status = error.status && error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) console.error('缓存 API 请求处理失败', error);
  apiError(res, status, status === 500 ? '服务器内部错误' : '无效的请求体');
});

// 启动（被 import 时不自动监听，便于测试）
if (require.main === module) {
  initDb();
  app.listen({ port: PORT, host: BIND_ADDRESS }, () => {
    console.log(`【VideoAdGuard】自建缓存服务已启动: http://${BIND_ADDRESS || '0.0.0.0'}:${PORT}`);
  });
}

export { app, initDb };
