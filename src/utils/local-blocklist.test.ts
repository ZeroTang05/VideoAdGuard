/** 验证三平台本地外部黑名单解析、主页链接提取与 JSON 备份导入导出逻辑。 */
import { describe, expect, it } from 'vitest';
import {
  buildProfileUrl,
  localBlockStorageKey,
  normalizeBlockAuthorId,
  parseBlocklistBackup,
  parseBlocklistFromStorage,
  serializeBlocklistBackup,
} from './local-blocklist';

describe('三平台本地外部黑名单管理', () => {
  it('支持纯 ID 与主页链接提取并校验各平台账号标识', () => {
    expect(normalizeBlockAuthorId('bilibili', '12345678')).toBe('12345678');
    expect(normalizeBlockAuthorId('bilibili', 'https://space.bilibili.com/3747581299526926/dynamic')).toBe('3747581299526926');
    expect(normalizeBlockAuthorId('bilibili', 'not-a-uid')).toBeNull();

    expect(normalizeBlockAuthorId('douyin', 'https://www.douyin.com/user/MS4wLjABAAAA_demo_sec_uid_01?from=tab')).toBe('MS4wLjABAAAA_demo_sec_uid_01');
    expect(normalizeBlockAuthorId('xiaohongshu', 'https://www.xiaohongshu.com/user/profile/654852070000000030031079')).toBe('654852070000000030031079');
  });

  it('从 chrome.storage.local 提取三平台本机名单与云端共享数量', () => {
    const parsed = parseBlocklistFromStorage({
      'aiCommentBlocked:1001': true,
      'aiCommentBlocked:1002': false,
      'socialCommentBlocked:douyin:MS4wLjABAAAA_dy_0001': true,
      'socialCommentBlocked:xiaohongshu:654852070000000030031079': true,
      aiCommentReviewedSharedUids: ['1', '2', '3'],
      'socialCommentReviewedShared:douyin': ['a', 'b'],
      'socialCommentReviewedShared:xiaohongshu': ['x'],
    });
    expect(parsed.local).toEqual({
      bilibili: ['1001'],
      douyin: ['MS4wLjABAAAA_dy_0001'],
      xiaohongshu: ['654852070000000030031079'],
    });
    expect(parsed.sharedCounts).toEqual({ bilibili: 3, douyin: 2, xiaohongshu: 1 });
    expect(localBlockStorageKey('bilibili', '1001')).toBe('aiCommentBlocked:1001');
    expect(localBlockStorageKey('douyin', 'MS4wLjABAAAA_dy_0001')).toBe('socialCommentBlocked:douyin:MS4wLjABAAAA_dy_0001');
    expect(buildProfileUrl('bilibili', '1001')).toBe('https://space.bilibili.com/1001');
  });

  it('支持 JSON 备份导出与导入去重校验', () => {
    const json = serializeBlocklistBackup({
      bilibili: ['2002', '1001', '1001'],
      douyin: ['MS4wLjABAAAA_dy_0001'],
      xiaohongshu: ['654852070000000030031079'],
    }, new Date('2026-12-22T00:00:00.000Z'));

    expect(parseBlocklistBackup(json)).toEqual({
      bilibili: ['1001', '2002'],
      douyin: ['MS4wLjABAAAA_dy_0001'],
      xiaohongshu: ['654852070000000030031079'],
    });
    expect(() => parseBlocklistBackup('invalid json')).toThrow('JSON');
  });
});
