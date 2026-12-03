/** 由扩展后台保存安装签名私钥并签发共享 API 请求。 */
import { CLOUD_CACHE_ORIGIN } from './cloud-config';
import { loadOrCreateLocalKey } from './secret-storage';

interface Installation {
  id: string;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
}

let installation: Promise<Installation> | undefined;

function isInstallation(value: unknown): value is Installation {
  if (!value || typeof value !== 'object') return false;
  const stored = value as Partial<Installation>;
  return typeof stored.id === 'string' && stored.privateKey instanceof CryptoKey && stored.publicKey instanceof CryptoKey;
}

function getInstallation(): Promise<Installation> {
  return installation ??= loadOrCreateLocalKey('cloud-installation-v1', isInstallation, async () => ({
    id: crypto.randomUUID(),
    ...await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']),
  })).catch(error => {
    installation = undefined;
    throw error;
  });
}

let registration: Promise<void> | undefined;

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 自动注册安装公钥，使用私钥签名证明当前安装持有对应密钥。 */
async function registerInstallation(): Promise<void> {
  const { id, privateKey, publicKey } = await getInstallation();
  const { x, y } = await crypto.subtle.exportKey('jwk', publicKey);
  const timestamp = String(Date.now());
  const nonce = crypto.randomUUID();
  const encoder = new TextEncoder();
  const payload = JSON.stringify(['vag-register-v1', id, x, y, timestamp, nonce]);
  const signature = base64Url(new Uint8Array(await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' }, privateKey, encoder.encode(payload),
  )));
  const response = await fetch(CLOUD_CACHE_ORIGIN + '/auth/register', {
    method: 'POST', body: JSON.stringify({ id, x, y, timestamp, nonce, signature }),
    credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(6000),
    headers: { 'Content-Type': 'application/json', 'X-VAG-Client': '1' },
  });
  if (!response.ok) {
    const result = await response.json() as { error?: string };
    throw new Error(result.error || '共享服务安装注册失败');
  }
}

/** 签名绑定实际 URL、方法、时间、随机数和发送的原始 JSON 字节。 */
async function fetchSignedRequest(url: URL, method: 'GET' | 'POST', body: string, timeout: number): Promise<Response> {
  if (url.origin !== CLOUD_CACHE_ORIGIN || !url.pathname.startsWith('/api/') || url.hash) {
    throw new Error('无效的共享服务地址');
  }
  const { id, privateKey } = await getInstallation();
  const timestamp = String(Date.now());
  const nonce = crypto.randomUUID();
  const encoder = new TextEncoder();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(body)));
  const digest = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
  const payload = JSON.stringify(['vag-v1', id, timestamp, nonce, method, url.pathname + url.search, digest]);
  const bytes = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, encoder.encode(payload)));
  const signature = base64Url(bytes);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      method, body: method === 'POST' ? body : undefined,
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
      headers: {
        'X-VAG-Install': id, 'X-VAG-Time': timestamp, 'X-VAG-Nonce': nonce, 'X-VAG-Signature': signature,
        'Content-Type': 'application/json',
      },
    });
    return new Response(await response.text(), { status: response.status, headers: response.headers });
  } finally {
    clearTimeout(timer);
  }
}

/** 首次请求遇到未注册身份时自动登记，后续直接发送带新随机数的签名请求。 */
export async function signedCloudFetch(url: URL, method: 'GET' | 'POST', body: string, timeout: number): Promise<Response> {
  const response = await fetchSignedRequest(url, method, body, timeout);
  if (response.status !== 401) return response;
  registration ??= registerInstallation().catch(error => {
    registration = undefined;
    throw error;
  });
  await registration;
  return fetchSignedRequest(url, method, body, timeout);
}

