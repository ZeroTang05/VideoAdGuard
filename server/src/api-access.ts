/** 安装授权、请求签名与共享 API 的访问边界。 */
import { createHash, createPublicKey, verify } from 'node:crypto';
import express, { type Request, type Response } from 'express';
import { approveApiInstallation, consumeApiNonce, kvGet } from './db';
import { checkRateLimit, maybeCleanupRateLimit } from './rateLimit';
import { MAX_BODY_SIZE } from './validate';

const KEY_PREFIX = 'api-install:';
const SIGNATURE_WINDOW_MS = 60_000;
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const COORDINATE = /^[A-Za-z0-9_-]{43}$/;
const EXTENSION_ORIGIN = /^(?:chrome-extension:\/\/[a-p]{32}|moz-extension:\/\/[0-9a-f-]{36})$/;

export function apiError(res: Response, status: number, error: string): void {
  res.status(status).json({ success: false, error });
}

function extensionRequest(req: Request): boolean {
  const origin = req.get('Origin');
  return origin === undefined || EXTENSION_ORIGIN.test(origin);
}

/** 安装自注册先按 IP 和全局限额控制，再验证安装私钥持有证明。 */
export const enrollment = express.Router();
enrollment.use((_req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  next();
});
enrollment.post('/register', (req, res, next) => {
  if (!extensionRequest(req) || req.get('X-VAG-Client') !== '1') return apiError(res, 403, '来源不受支持');
  maybeCleanupRateLimit();
  if (!checkRateLimit(`enrollment:${req.ip}`, { max: 10, windowMs: 3_600_000 })
    || !checkRateLimit('enrollment:global', { max: 100, windowMs: 3_600_000 })) {
    return apiError(res, 429, '安装注册过于频繁，请稍后重试');
  }
  next();
}, express.json({ limit: '1kb', inflate: false }), (req, res) => {
  const { id, x, y, timestamp, nonce, signature } = req.body ?? {};
  const time = Number(timestamp);
  if (typeof id !== 'string' || !ID.test(id) || typeof x !== 'string' || !COORDINATE.test(x)
    || typeof y !== 'string' || !COORDINATE.test(y) || typeof timestamp !== 'string' || !/^\d{13}$/.test(timestamp)
    || Math.abs(Date.now() - time) > SIGNATURE_WINDOW_MS || typeof nonce !== 'string' || !ID.test(nonce)
    || typeof signature !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(signature)) {
    return apiError(res, 400, '无效的安装注册信息');
  }
  let publicKey: string;
  try {
    const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x, y }, format: 'jwk' });
    const payload = JSON.stringify(['vag-register-v1', id, x, y, timestamp, nonce]);
    if (!verify('sha256', Buffer.from(payload), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))) {
      return apiError(res, 401, '安装签名无效');
    }
    publicKey = key.export({ format: 'pem', type: 'spki' }).toString();
  } catch {
    return apiError(res, 400, '无效的安装公钥');
  }
  if (!consumeApiNonce('register-' + id, time, nonce, Date.now())) return apiError(res, 409, '注册请求已处理');
  const existing = kvGet(KEY_PREFIX + id);
  if (existing && existing !== publicKey) return apiError(res, 409, '安装身份已被使用');
  if (!existing && !approveApiInstallation(id, publicKey)) return apiError(res, 409, '安装身份已被使用');
  res.json({ success: true });
});

/** 先按来源和 IP 限流，再读取请求体、验签和按安装限流。 */
export const protectedApi = express.Router();
protectedApi.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  maybeCleanupRateLimit();
  if (!checkRateLimit(`api:${req.ip}`, { max: 100, windowMs: 10_000 })
    || !checkRateLimit('api:global', { max: 2000, windowMs: 10_000 })) return apiError(res, 429, '请求过于频繁');
  if (!extensionRequest(req) || (req.method !== 'GET' && req.method !== 'POST')) {
    return apiError(res, 403, '来源或请求方法不受支持');
  }

  const id = req.get('X-VAG-Install') ?? '';
  const timestamp = req.get('X-VAG-Time') ?? '';
  const nonce = req.get('X-VAG-Nonce') ?? '';
  const signature = req.get('X-VAG-Signature') ?? '';
  const time = Number(timestamp);
  if (!ID.test(id) || !ID.test(nonce) || !/^\d{13}$/.test(timestamp) || !/^[A-Za-z0-9_-]{86}$/.test(signature)
    || Math.abs(Date.now() - time) > SIGNATURE_WINDOW_MS) return apiError(res, 401, '缺少有效的安装签名');
  const publicKey = kvGet(KEY_PREFIX + id);
  if (!publicKey) return apiError(res, 401, '安装身份尚未注册');
  if (req.method === 'POST' && !req.is('application/json')) return apiError(res, 415, '请求体必须是 JSON');
  res.locals.signature = { id, timestamp, time, nonce, signature, publicKey };
  next();
});

protectedApi.use(express.raw({ type: () => true, limit: MAX_BODY_SIZE, inflate: false }), (req, res, next) => {
  const { id, timestamp, time, nonce, signature, publicKey } = res.locals.signature;
  const raw: Buffer = req.body ?? Buffer.alloc(0);
  const digest = createHash('sha256').update(raw).digest('hex');
  const payload = JSON.stringify(['vag-v1', id, timestamp, nonce, req.method, req.originalUrl, digest]);
  const now = Date.now();
  if (Math.abs(now - time) > SIGNATURE_WINDOW_MS || !verify('sha256', Buffer.from(payload),
    { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))) {
    return apiError(res, 401, '安装签名无效');
  }

  // 批量查询虽然用 POST 传参数，仍使用读取额度。
  const read = req.method === 'GET' || req.path === '/batch' || req.path === '/archive/batch';
  const operation = read ? 'read' : 'write';
  const windowMs = read ? 10_000 : 60_000;
  if (!consumeApiNonce(id, time, nonce, now)) return apiError(res, 409, '请求已处理');
  if (!checkRateLimit(`install:${id}:${operation}`, { max: read ? 35 : 16, windowMs })) {
    return apiError(res, 429, '安装请求过于频繁');
  }
  if (req.method === 'POST') {
    try {
      req.body = JSON.parse(raw.toString('utf8'));
    } catch {
      return apiError(res, 400, '请求体必须是 JSON');
    }
  }
  res.locals.installId = id;
  next();
});
