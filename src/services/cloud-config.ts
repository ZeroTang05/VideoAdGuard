/** 多源共享缓存后端配置：默认采用 TXY 主用 + Cloudflare Worker 备用，支持用户自由增删与调整主备顺序。 */

export const DEFAULT_CLOUD_CACHE_ORIGIN = 'https://vag-api.xiaobaozi.cn';
export const DEFAULT_CLOUD_CACHE_BACKUP_ORIGIN = 'https://videoadguard-api.0100320.xyz';
export const DEFAULT_CLOUD_CACHE_ORIGINS: readonly string[] = [
  DEFAULT_CLOUD_CACHE_ORIGIN,
  DEFAULT_CLOUD_CACHE_BACKUP_ORIGIN,
];
export const CLOUD_CACHE_ORIGINS_STORAGE_KEY = 'cloudCacheOrigins';

export interface CloudCachePreset {
  nameKey: string;
  fallbackName: string;
  origin: string;
}

export const CLOUD_CACHE_PRESETS: CloudCachePreset[] = [
  { nameKey: 'cloudBackendOfficial', fallbackName: '官方主用节点', origin: DEFAULT_CLOUD_CACHE_ORIGIN },
  { nameKey: 'cloudBackendOfficialBackup', fallbackName: '官方备用节点', origin: DEFAULT_CLOUD_CACHE_BACKUP_ORIGIN },
  { nameKey: 'cloudBackendLocal', fallbackName: '本机调试节点', origin: 'http://127.0.0.1:8787' },
];

export interface AddCloudOriginResult {
  origins: string[];
  added?: string;
  error?: 'invalid' | 'duplicate';
}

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

/** 标准化并去重多源后端列表；空列表或无有效项时回退为官方默认（TXY 主用 + CF 备用）。 */
export function resolveCloudCacheOrigins(stored: unknown): string[] {
  if (!Array.isArray(stored)) return [...DEFAULT_CLOUD_CACHE_ORIGINS];
  const seen = new Set<string>();
  const resolved: string[] = [];
  for (const item of stored) {
    const normalized = normalizeCloudCacheOrigin(item);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    resolved.push(normalized);
  }
  return resolved.length > 0 ? resolved : [...DEFAULT_CLOUD_CACHE_ORIGINS];
}

/** 向当前多源列表新增一个节点（默认追加为备用，asPrimary=true 时插至主用位置）。 */
export function addCloudCacheOrigin(
  current: string[],
  raw: string,
  asPrimary = false,
): AddCloudOriginResult {
  const normalized = normalizeCloudCacheOrigin(raw);
  if (!normalized) return { origins: current, error: 'invalid' };
  const base = resolveCloudCacheOrigins(current);
  if (base.includes(normalized)) return { origins: base, error: 'duplicate' };
  const origins = asPrimary ? [normalized, ...base] : [...base, normalized];
  return { origins, added: normalized };
}

/** 将指定节点提升为主用（索引 0），其余节点保持原有顺序作为备用。 */
export function promoteCloudCacheOrigin(current: string[], target: string): string[] {
  const base = resolveCloudCacheOrigins(current);
  if (!base.includes(target)) return base;
  return [target, ...base.filter(origin => origin !== target)];
}

/** 移除指定节点；仅剩最后一个节点时保留不变，确保始终存在主用节点。 */
export function removeCloudCacheOrigin(current: string[], target: string): string[] {
  const base = resolveCloudCacheOrigins(current);
  if (base.length <= 1) return base;
  const remaining = base.filter(origin => origin !== target);
  return remaining.length > 0 ? remaining : base;
}

function isDefaultCloudOrigins(origins: string[]): boolean {
  return origins.length === DEFAULT_CLOUD_CACHE_ORIGINS.length
    && origins.every((origin, index) => origin === DEFAULT_CLOUD_CACHE_ORIGINS[index]);
}

/** 从扩展本地存储读取已配置的共享后端列表（首项为主用，其余按序为备用）。 */
export async function loadCloudCacheOrigins(): Promise<string[]> {
  const stored = await chrome.storage.local.get([CLOUD_CACHE_ORIGINS_STORAGE_KEY]);
  return resolveCloudCacheOrigins(stored[CLOUD_CACHE_ORIGINS_STORAGE_KEY]);
}

/** 保存多源共享后端列表；与官方默认主备列表一致时清理冗余存储键。 */
export async function saveCloudCacheOrigins(origins: string[]): Promise<string[]> {
  const resolved = resolveCloudCacheOrigins(origins);
  if (isDefaultCloudOrigins(resolved)) {
    await chrome.storage.local.remove(CLOUD_CACHE_ORIGINS_STORAGE_KEY);
  } else {
    await chrome.storage.local.set({ [CLOUD_CACHE_ORIGINS_STORAGE_KEY]: resolved });
  }
  return resolved;
}
