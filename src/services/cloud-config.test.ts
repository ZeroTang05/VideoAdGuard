/** 验证多源共享缓存后端地址的标准化、默认主备顺序（TXY 主用 + CF 备用）、去重与主备调整逻辑。 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CLOUD_CACHE_BACKUP_ORIGIN,
  DEFAULT_CLOUD_CACHE_ORIGIN,
  DEFAULT_CLOUD_CACHE_ORIGINS,
  addCloudCacheOrigin,
  normalizeCloudCacheOrigin,
  promoteCloudCacheOrigin,
  removeCloudCacheOrigin,
  resolveCloudCacheOrigins,
} from './cloud-config';

describe('多源共享缓存后端配置', () => {
  it('接受标准 HTTPS 地址、自定义端口与本机 HTTP 调试端口', () => {
    expect(normalizeCloudCacheOrigin('https://vag-api.xiaobaozi.cn')).toBe('https://vag-api.xiaobaozi.cn');
    expect(normalizeCloudCacheOrigin('https://vag-api.example.com:8443/')).toBe('https://vag-api.example.com:8443');
    expect(normalizeCloudCacheOrigin('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787');
    expect(normalizeCloudCacheOrigin('http://localhost:9876/')).toBe('http://localhost:9876');
    expect(normalizeCloudCacheOrigin('http://[::1]:8787')).toBe('http://[::1]:8787');
  });

  it('拒绝远程明文 HTTP、带路径/查询参数/凭据或非法地址', () => {
    expect(normalizeCloudCacheOrigin('http://vag-api.example.com:8787')).toBeNull();
    expect(normalizeCloudCacheOrigin('https://vag-api.example.com/api')).toBeNull();
    expect(normalizeCloudCacheOrigin('https://vag-api.example.com/?a=1')).toBeNull();
    expect(normalizeCloudCacheOrigin('https://user:pass@vag-api.example.com')).toBeNull();
    expect(normalizeCloudCacheOrigin('ftp://vag-api.example.com')).toBeNull();
    expect(normalizeCloudCacheOrigin('not-a-url')).toBeNull();
    expect(normalizeCloudCacheOrigin('')).toBeNull();
  });

  it('空值或无效列表回退官方默认主备节点（TXY 主用 + CF 备用），并自动过滤无效项与去重', () => {
    expect(DEFAULT_CLOUD_CACHE_ORIGINS).toEqual([
      DEFAULT_CLOUD_CACHE_ORIGIN,
      DEFAULT_CLOUD_CACHE_BACKUP_ORIGIN,
    ]);
    expect(resolveCloudCacheOrigins(undefined)).toEqual([...DEFAULT_CLOUD_CACHE_ORIGINS]);
    expect(resolveCloudCacheOrigins([])).toEqual([...DEFAULT_CLOUD_CACHE_ORIGINS]);
    expect(resolveCloudCacheOrigins(['http://invalid.example.com'])).toEqual([...DEFAULT_CLOUD_CACHE_ORIGINS]);
    expect(resolveCloudCacheOrigins([
      'https://primary.example.com/',
      'http://bad.example.com',
      'https://backup.example.com:8443',
      'https://primary.example.com',
    ])).toEqual([
      'https://primary.example.com',
      'https://backup.example.com:8443',
    ]);
  });

  it('支持添加备用/主用节点、拒绝重复项、设为主用以及保留至少一个节点', () => {
    const first = addCloudCacheOrigin([...DEFAULT_CLOUD_CACHE_ORIGINS], 'https://backup1.example.com/');
    expect(first).toEqual({
      origins: [DEFAULT_CLOUD_CACHE_ORIGIN, DEFAULT_CLOUD_CACHE_BACKUP_ORIGIN, 'https://backup1.example.com'],
      added: 'https://backup1.example.com',
    });

    const dup = addCloudCacheOrigin(first.origins, DEFAULT_CLOUD_CACHE_BACKUP_ORIGIN);
    expect(dup.error).toBe('duplicate');

    const asPrimary = addCloudCacheOrigin(first.origins, 'https://self.example.com:8443', true);
    expect(asPrimary.origins).toEqual([
      'https://self.example.com:8443',
      DEFAULT_CLOUD_CACHE_ORIGIN,
      DEFAULT_CLOUD_CACHE_BACKUP_ORIGIN,
      'https://backup1.example.com',
    ]);

    const promoted = promoteCloudCacheOrigin(asPrimary.origins, 'https://backup1.example.com');
    expect(promoted).toEqual([
      'https://backup1.example.com',
      'https://self.example.com:8443',
      DEFAULT_CLOUD_CACHE_ORIGIN,
      DEFAULT_CLOUD_CACHE_BACKUP_ORIGIN,
    ]);

    const removed = removeCloudCacheOrigin(promoted, 'https://self.example.com:8443');
    expect(removed).toEqual([
      'https://backup1.example.com',
      DEFAULT_CLOUD_CACHE_ORIGIN,
      DEFAULT_CLOUD_CACHE_BACKUP_ORIGIN,
    ]);

    const single = removeCloudCacheOrigin([DEFAULT_CLOUD_CACHE_ORIGIN], DEFAULT_CLOUD_CACHE_ORIGIN);
    expect(single).toEqual([DEFAULT_CLOUD_CACHE_ORIGIN]);
  });
});
