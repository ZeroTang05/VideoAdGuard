/** 验证共享缓存后端地址的标准化与安全边界（支持自定义端口与本机调试端口）。 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CLOUD_CACHE_ORIGIN,
  normalizeCloudCacheOrigin,
  resolveCloudCacheOrigin,
} from './cloud-config';

describe('共享缓存后端地址校验', () => {
  it('接受标准 HTTPS 地址、自定义端口与末尾斜杠', () => {
    expect(normalizeCloudCacheOrigin('https://vag-api.xiaobaozi.cn')).toBe('https://vag-api.xiaobaozi.cn');
    expect(normalizeCloudCacheOrigin('https://vag-api.example.com:8443/')).toBe('https://vag-api.example.com:8443');
    expect(normalizeCloudCacheOrigin('  https://cache.example.org:9443  ')).toBe('https://cache.example.org:9443');
  });

  it('允许本机调试使用 HTTP 与自定义端口', () => {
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

  it('空值或无效配置自动回退官方默认节点', () => {
    expect(resolveCloudCacheOrigin(undefined)).toBe(DEFAULT_CLOUD_CACHE_ORIGIN);
    expect(resolveCloudCacheOrigin('')).toBe(DEFAULT_CLOUD_CACHE_ORIGIN);
    expect(resolveCloudCacheOrigin('http://example.com')).toBe(DEFAULT_CLOUD_CACHE_ORIGIN);
    expect(resolveCloudCacheOrigin('https://custom.example.com:8443/')).toBe('https://custom.example.com:8443');
  });
});
