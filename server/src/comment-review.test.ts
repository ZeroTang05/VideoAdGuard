/** 验证评论核验时的昵称与账号 LV 等级提取及复核载荷构建。 */
import { describe, expect, it } from 'vitest';
import { extractVerifiedComment, parseBilibiliLevel, type BilibiliReply } from './comment-review';
import { buildReviewPayload, parseReviewVerdict } from './comment-review-model';

describe('评论核验与账号 LV 等级提取', () => {
  it('提取 B 站评论中的昵称和 0~6 账号等级', () => {
    const reply: BilibiliReply = {
      oid_str: '117681416116825',
      rpid_str: '321368054529',
      mid_str: '123456',
      member: { mid: '123456', uname: ' 某条大肥鱼 ', level_info: { current_level: 2 } },
      content: { message: '这段视频逻辑非常清晰，从三个维度总结一下。' },
    };
    const verified = extractVerifiedComment(reply, {
      aid: '117681416116825',
      replyId: '321368054529',
      uid: '123456',
      text: '这段视频逻辑非常清晰，从三个维度总结一下。',
    });
    expect(verified).toEqual({
      text: '这段视频逻辑非常清晰，从三个维度总结一下。',
      nickname: '某条大肥鱼',
      level: 2,
    });
    expect(JSON.parse(buildReviewPayload(verified!))).toEqual({
      nickname: '某条大肥鱼',
      level: 2,
      comment: '这段视频逻辑非常清晰，从三个维度总结一下。',
    });
  });

  it('作者或原文不一致时拒绝通过核验', () => {
    const reply: BilibiliReply = {
      oid_str: '100',
      rpid_str: '200',
      mid_str: '300',
      member: { mid: '300', uname: '路人', level_info: { current_level: 5 } },
      content: { message: '真实原文' },
    };
    expect(extractVerifiedComment(reply, { aid: '100', replyId: '200', uid: '300', text: '被篡改原文' })).toBeNull();
    expect(extractVerifiedComment(reply, { aid: '100', replyId: '200', uid: '999', text: '真实原文' })).toBeNull();
  });

  it('只接受 0~6 的整数作为合法账号等级', () => {
    for (const valid of [0, 1, 2, 3, 4, 5, 6]) {
      expect(parseBilibiliLevel(valid)).toBe(valid);
    }
    for (const invalid of [-1, 7, 2.5, '3', null, undefined]) {
      expect(parseBilibiliLevel(invalid)).toBeNull();
    }
  });

  it('只解析模型返回的极简 verdict 字段', () => {
    expect(parseReviewVerdict('{"verdict":"strongly_suspected"}')).toBe(true);
    expect(parseReviewVerdict('{"verdict":"uncertain"}')).toBe(false);
    expect(() => parseReviewVerdict('{"verdict":"unknown"}')).toThrow('无效的评论复核结果');
    expect(() => parseReviewVerdict('not json')).toThrow('没有返回有效 JSON');
  });

  it('真实 B 站 /x/v2/reply/detail 接口返回可解析的账号 LV 等级与昵称', async () => {
    const aid = '117681416116825';
    const rootId = '321368054529';
    const headers = { Referer: 'https://www.bilibili.com/', 'User-Agent': 'Mozilla/5.0' };
    const detail = await fetch(`https://api.bilibili.com/x/v2/reply/detail?type=1&oid=${aid}&root=${rootId}`, {
      headers,
      signal: AbortSignal.timeout(7_000),
    }).then(response => response.json()) as { code?: number; data?: { root?: BilibiliReply } };
    expect(detail.code).toBe(0);
    const root = detail.data?.root;
    expect(root).toBeDefined();

    const text = root!.content!.message!.replace(/\r\n?/g, '\n').trim();
    const uid = root!.mid_str ?? root!.member?.mid ?? String(root!.mid);
    const replyId = root!.rpid_str ?? String(root!.rpid);
    const verified = extractVerifiedComment(root, { aid, replyId, uid, text });
    expect(verified).not.toBeNull();
    expect(verified!.level).toBeTypeOf('number');
    expect(verified!.level!).toBeGreaterThanOrEqual(0);
    expect(verified!.level!).toBeLessThanOrEqual(6);
    expect(verified!.nickname.length).toBeGreaterThan(0);
  }, 15_000);
});
