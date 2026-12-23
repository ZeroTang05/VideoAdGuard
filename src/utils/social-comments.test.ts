/** 验证小红书与抖音评论屏蔽的平台识别、ID 提取、接口匹配与响应过滤逻辑。 */
import { describe, expect, it } from 'vitest';
import {
  detectSocialPlatform,
  extractDouyinCommentIdFromTooltipId,
  extractDouyinSecUidFromHref,
  extractXhsUserIdFromHref,
  filterDouyinCommentPayload,
  filterXhsCommentPayload,
  matchSocialCommentApi,
  normalizeDouyinCommentId,
  normalizeDouyinSecUid,
  normalizeXhsId,
} from './social-comments';

describe('平台识别与 ID 提取', () => {
  it('正确识别小红书与抖音主机名，忽略其他域名', () => {
    expect(detectSocialPlatform('www.xiaohongshu.com')).toBe('xiaohongshu');
    expect(detectSocialPlatform('xiaohongshu.com')).toBe('xiaohongshu');
    expect(detectSocialPlatform('www.douyin.com')).toBe('douyin');
    expect(detectSocialPlatform('www.bilibili.com')).toBeNull();
    expect(detectSocialPlatform('fake-douyin.com')).toBeNull();
  });

  it('从主页链接正确提取小红书 user_id 与抖音 sec_uid', () => {
    expect(extractXhsUserIdFromHref(
      '/user/profile/698956ea0000000019031998?channel_type=web_explore_feed&xsec_token=abc',
    )).toBe('698956ea0000000019031998');
    expect(extractXhsUserIdFromHref('/explore/6b27935e0000000028023b4d')).toBeUndefined();

    const secUid = 'MS4wLjABAAAA0123456789abcdef_XYZ-9876543210abcdef0123456789';
    expect(extractDouyinSecUidFromHref(`//www.douyin.com/user/${secUid}?from_tab_name=main`)).toBe(secUid);
    expect(extractDouyinSecUidFromHref('https://www.douyin.com/video/7721387154357666587')).toBeUndefined();
  });

  it('严格校验 ID 格式', () => {
    expect(normalizeXhsId('6b27ab1a000000002c001c08')).toBe('6b27ab1a000000002c001c08');
    expect(normalizeXhsId('bad/id')).toBeUndefined();
    expect(normalizeDouyinSecUid('MS4wLjABAAAA1234567890')).toBe('MS4wLjABAAAA1234567890');
    expect(normalizeDouyinSecUid('short')).toBeUndefined();
    expect(normalizeDouyinCommentId('7721387154357666587')).toBe('7721387154357666587');
    expect(normalizeDouyinCommentId(0)).toBeUndefined();
    expect(extractDouyinCommentIdFromTooltipId('tooltip_7721394378488922895')).toBe('7721394378488922895');
    expect(extractDouyinCommentIdFromTooltipId('other_7721394378488922895')).toBeUndefined();
    expect(extractDouyinCommentIdFromTooltipId('tooltip_abc')).toBeUndefined();
  });
});

describe('评论接口 URL 路由匹配', () => {
  it('匹配小红书一级与二级评论接口，放行 feed 等非评论接口', () => {
    expect(matchSocialCommentApi(
      'xiaohongshu',
      new URL('https://edith.xiaohongshu.com/api/sns/web/v2/comment/page?note_id=123'),
    )).toEqual({ platform: 'xiaohongshu', kind: 'root' });
    expect(matchSocialCommentApi(
      'xiaohongshu',
      new URL('https://edith.xiaohongshu.com/api/sns/web/v2/comment/sub/page?note_id=123&root_comment_id=456'),
    )).toEqual({ platform: 'xiaohongshu', kind: 'sub' });
    expect(matchSocialCommentApi(
      'xiaohongshu',
      new URL('https://edith.xiaohongshu.com/api/sns/web/v1/feed'),
    )).toBeNull();
  });

  it('匹配抖音一级与二级评论接口（兼容有无尾斜杠）', () => {
    expect(matchSocialCommentApi(
      'douyin',
      new URL('https://www.douyin.com/aweme/v1/web/comment/list/?aweme_id=123'),
    )).toEqual({ platform: 'douyin', kind: 'root' });
    expect(matchSocialCommentApi(
      'douyin',
      new URL('https://www.douyin.com/aweme/v1/web/comment/list/reply/?item_id=123&comment_id=456'),
    )).toEqual({ platform: 'douyin', kind: 'sub' });
    expect(matchSocialCommentApi(
      'douyin',
      new URL('https://www.douyin.com/aweme/v1/web/tab/feed/'),
    )).toBeNull();
  });
});

describe('小红书评论响应过滤', () => {
  it('无子回复的被屏蔽一级评论直接删除；带子回复的主楼留壳但过滤其子评论', () => {
    const payload = {
      code: 0,
      success: true,
      data: {
        comments: [
          {
            id: '6b27ab1a000000002c001c01',
            note_id: '6b27935e0000000028023b4d',
            content: '无回复的广告评论',
            show_tags: [],
            sub_comment_count: '0',
            sub_comments: [],
            user_info: { user_id: '698956ea0000000019031991', nickname: 'SpamA' },
          },
          {
            id: '6b27ab1a000000002c001c02',
            note_id: '6b27935e0000000028023b4d',
            content: '带回复的被屏蔽主评论',
            show_tags: [],
            sub_comment_count: '2',
            sub_comments: [
              {
                id: '6b27abf6000000003a033a61',
                note_id: '6b27935e0000000028023b4d',
                content: '被屏蔽子回复',
                show_tags: [],
                target_comment: { id: '6b27ab1a000000002c001c02' },
                user_info: { user_id: '698956ea0000000019031992', nickname: 'SpamB' },
              },
              {
                id: '6b27abf6000000003a033a62',
                note_id: '6b27935e0000000028023b4d',
                content: '作者正常回复',
                show_tags: ['is_author'],
                target_comment: { id: '6b27ab1a000000002c001c02' },
                user_info: { user_id: '698956ea0000000019031999', nickname: 'Author' },
              },
            ],
            user_info: { user_id: '698956ea0000000019031991', nickname: 'SpamA' },
          },
        ],
      },
    };

    const blocked = new Set(['698956ea0000000019031991', '698956ea0000000019031992']);
    const result = filterXhsCommentPayload(payload, blocked, 'root');

    expect(result.changed).toBe(true);
    expect(result.items).toHaveLength(4);
    expect(result.items.find(i => i.commentId === '6b27abf6000000003a033a62')?.isAuthor).toBe(true);
    expect(payload.data.comments).toHaveLength(1);
    expect(payload.data.comments[0].id).toBe('6b27ab1a000000002c001c02');
    expect(payload.data.comments[0].sub_comments).toHaveLength(1);
    expect(payload.data.comments[0].sub_comments[0].id).toBe('6b27abf6000000003a033a62');
  });

  it('二级评论接口命中即直接移除并记录 rootCommentId', () => {
    const payload = {
      code: 0,
      data: {
        comments: [
          {
            id: '6b27abf6000000003a033a61',
            note_id: '6b27935e0000000028023b4d',
            content: '二级垃圾评论',
            show_tags: [],
            user_info: { user_id: '698956ea0000000019031992', nickname: 'SpamB' },
          },
          {
            id: '6b27abf6000000003a033a63',
            note_id: '6b27935e0000000028023b4d',
            content: '正常二级评论',
            show_tags: [],
            user_info: { user_id: '698956ea0000000019031993', nickname: 'Normal' },
          },
        ],
      },
    };

    const result = filterXhsCommentPayload(
      payload,
      new Set(['698956ea0000000019031992']),
      'sub',
      '6b27ab1a000000002c001c02',
    );
    expect(result.changed).toBe(true);
    expect(payload.data.comments.map(c => c.id)).toEqual(['6b27abf6000000003a033a63']);
    expect(result.items[0].rootCommentId).toBe('6b27ab1a000000002c001c02');
  });
});

describe('抖音评论响应过滤', () => {
  const secSpam = 'MS4wLjABAAAA_spam_user_sec_uid_0000000000000000000001';
  const secNormal = 'MS4wLjABAAAA_normal_user_sec_uid_00000000000000000002';

  it('无楼中楼的被屏蔽一级评论直接删除；有楼中楼的主评论留壳', () => {
    const payload = {
      status_code: 0,
      comments: [
        {
          cid: '7721387154357666501',
          aweme_id: '7721300000000000001',
          text: '无回复 AI 评论',
          reply_id: '0',
          reply_comment_total: 0,
          label_text: '',
          user: { uid: '10000000001', sec_uid: secSpam, nickname: 'Bot1' },
        },
        {
          cid: '7721387154357666502',
          aweme_id: '7721300000000000001',
          text: '带楼中楼的被屏蔽评论',
          reply_id: '0',
          reply_comment_total: 4,
          label_text: '',
          user: { uid: '10000000001', sec_uid: secSpam, nickname: 'Bot1' },
        },
        {
          cid: '7721387154357666503',
          aweme_id: '7721300000000000001',
          text: '作者回复',
          reply_id: '0',
          reply_comment_total: 0,
          label_text: '作者',
          user: { uid: '10000000002', sec_uid: secNormal, nickname: 'Creator' },
        },
      ],
    };

    const result = filterDouyinCommentPayload(payload, new Set([secSpam]), 'root');
    expect(result.changed).toBe(true);
    expect(payload.comments.map(c => c.cid)).toEqual(['7721387154357666502', '7721387154357666503']);
    expect(result.items.find(i => i.commentId === '7721387154357666503')?.isAuthor).toBe(true);
    expect(result.items[0].rawUid).toBe('10000000001');
  });

  it('抖音楼中楼回复接口命中即直接移除，且异常响应保持原样', () => {
    const payload = {
      status_code: 0,
      comments: [
        {
          cid: '7721387154357666591',
          aweme_id: '7721300000000000001',
          text: '楼中楼广告',
          reply_id: '7721387154357666502',
          root_comment_id: '7721387154357666502',
          user: { uid: '10000000001', sec_uid: secSpam, nickname: 'Bot1' },
        },
      ],
    };

    const result = filterDouyinCommentPayload(payload, new Set([secSpam]), 'sub');
    expect(result.changed).toBe(true);
    expect(payload.comments).toHaveLength(0);
    expect(result.items[0].rootCommentId).toBe('7721387154357666502');

    expect(filterDouyinCommentPayload({ status_code: 2154 }, new Set([secSpam]), 'root')).toEqual({
      items: [],
      changed: false,
    });
    expect(filterXhsCommentPayload(null, new Set(['abc']), 'root')).toEqual({
      items: [],
      changed: false,
    });
  });
});
