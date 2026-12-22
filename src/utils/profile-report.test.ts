/** 验证三平台个人主页 URL 识别、粉丝数换算、B 站等级提取与抖音主页接口解析。 */
import { describe, expect, it } from 'vitest';
import {
  extractDouyinProfileFromPayload,
  extractNicknameFromTitle,
  parseBilibiliLevelText,
  parseCompactCount,
  parseProfileUrl,
} from './profile-report';

describe('三平台个人主页 URL 与画像解析', () => {
  it('正确识别 B 站、抖音、小红书他人个人主页，忽略非主页与抖音 self', () => {
    expect(parseProfileUrl('https://space.bilibili.com/3747581299526926')).toEqual({
      platform: 'bilibili',
      authorId: '3747581299526926',
    });
    expect(parseProfileUrl('https://space.bilibili.com/3747581299526926/dynamic')).toEqual({
      platform: 'bilibili',
      authorId: '3747581299526926',
    });
    expect(parseProfileUrl('https://www.bilibili.com/video/BV1kr4h6fExw')).toBeNull();

    const secUid = 'MS4wLjABAAAA0123456789abcdef_XYZ-9876543210abcdef0123456789';
    expect(parseProfileUrl(`https://www.douyin.com/user/${secUid}?from_tab_name=main`)).toEqual({
      platform: 'douyin',
      authorId: secUid,
    });
    expect(parseProfileUrl('https://www.douyin.com/user/self')).toBeNull();

    expect(parseProfileUrl('https://www.xiaohongshu.com/user/profile/698956ea0000000019031998?xsec_token=abc')).toEqual({
      platform: 'xiaohongshu',
      authorId: '698956ea0000000019031998',
    });
    expect(parseProfileUrl('https://www.xiaohongshu.com/explore')).toBeNull();
  });

  it('正确解析中文数字缩写、B 站等级与标题兜底昵称', () => {
    expect(parseCompactCount('128')).toBe(128);
    expect(parseCompactCount('1,234')).toBe(1234);
    expect(parseCompactCount('1.2万')).toBe(12000);
    expect(parseCompactCount('3.5w')).toBe(35000);
    expect(parseCompactCount('0')).toBe(0);
    expect(parseCompactCount('暂无')).toBeUndefined();

    expect(parseBilibiliLevelText('LV2')).toBe(2);
    expect(parseBilibiliLevelText('icon-lv6')).toBe(6);
    expect(parseBilibiliLevelText('LV9')).toBeUndefined();

    expect(extractNicknameFromTitle('bilibili', '琉鱼LV666的个人空间-琉鱼LV666个人主页-哔哩哔哩视频')).toBe('琉鱼LV666');
    expect(extractNicknameFromTitle('douyin', '某测试用户的主页 - 抖音')).toBe('某测试用户');
    expect(extractNicknameFromTitle('xiaohongshu', '笔记达人 - 小红书')).toBe('笔记达人');
  });

  it('从抖音 /aweme/v1/web/user/profile/other 响应提取画像快照', () => {
    const secUid = 'MS4wLjABAAAA_test_profile_sec_uid_00000001';
    expect(extractDouyinProfileFromPayload({
      status_code: 0,
      user: {
        sec_uid: secUid,
        nickname: '测试引流号',
        signature: '看置顶进群',
        follower_count: 15,
      },
    })).toEqual({
      platform: 'douyin',
      authorId: secUid,
      nickname: '测试引流号',
      sign: '看置顶进群',
      follower: 15,
    });
    expect(extractDouyinProfileFromPayload({ status_code: 8, user: null })).toBeNull();
  });
});
