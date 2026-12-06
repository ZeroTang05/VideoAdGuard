/** 共享缓存后端地址配置：支持默认官方节点与用户自定义自建节点（含自定义端口）。 */

export const DEFAULT_CLOUD_CACHE_ORIGIN = 'https://vag-api.xiaobaozi.cn';
/** @deprecated 优先使用 DEFAULT_CLOUD_CACHE_ORIGIN 或 loadCloudCacheOrigin()。 */
export const CLOUD_CACHE_ORIGIN = DEFAULT_CLOUD_CACHE_ORIGIN;
export const CLOUD_CACHE_ORIGIN_STORAGE_KEY = 'cloudCacheOrigin';

export interface CloudCachePreset {
  nameKey: string;
  fallbackName: string;
  origin: string;
}

export const CLOUD_CACHE_PRESETS: CloudCachePreset[] = [
  { nameKey: 'cloudBackendOfficial', fallbackName: '官方默认节点', origin: DEFAULT_CLOUD_CACHE_ORIGIN },
  { nameKey: 'cloudBackendLocal', fallbackName: '本机调试节点 (8787)', origin: 'http://127.0.0.1:8787' },
];

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * 校验并标准化共享后端地址（仅保留 protocol + host + 可选端口）。
 * 远程节点强制要求 HTTPS；本机调试允许 HTTP。
 */
export function normalizeCloudCacheOrigin(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== '/' && url.pathname !== '') return null;

  const isHttps = url.protocol === 'https:';
  const isLocalHttp = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname.toLowerCase());
  if (!isHttps && !isLocalHttp) return null;

  return url.origin;
}

/** 解析已保存的共享后端地址，未配置或格式异常时回退到官方默认节点。 */
export function resolveCloudCacheOrigin(stored: unknown): string {
  return normalizeCloudCacheOrigin(stored) ?? DEFAULT_CLOUD_CACHE_ORIGIN;
}

/** 从扩展本地存储读取当前生效的共享后端地址。 */
export async function loadCloudCacheOrigin(): Promise<string> {
  const stored = await chrome.storage.local.get([CLOUD_CACHE_ORIGIN_STORAGE_KEY]);
  return resolveCloudCacheOrigin(stored[CLOUD_CACHE_ORIGIN_STORAGE_KEY]);
}
