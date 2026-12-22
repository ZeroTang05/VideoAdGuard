import { WbiUtils } from '../utils/wbi';
import { readReplyIdentity, type CommentIdentity } from '../utils/comment-replies';
import type { OfficialAiCheckOutcome } from '../utils/official-ai-scanner';

const BILIBILI_OFFICIAL_AI_NOTICE_ID = 78;
const SPACE_DM_PARAMS = {
  token: '',
  platform: 'web',
  web_location: '1550101',
  dm_img_list: '[]',
  dm_img_str: 'V2ViR0wgMS4wIChPcGVuR0wgRVMgMi4wIENocm9taXVtKQ',
  dm_cover_img_str: 'QU5HTEUgKEFwcGxlLCBBTkdMRSBNZXRhbCBSZW5kZXJlcjogQXBwbGUgTTEsIFVuc3BlY2lmaWVkIFZlcnNpb24pR29vZ2xlIEluYy4gKEFwcGxl',
  dm_img_inter: '{"ds":[],"wh":[3557,1996,42],"of":[0,0,0]}',
};

export interface VideoPart {
  bvid: string;
  cid: string;
  page: number;
  duration: number;
  title: string;
}

interface VideoInfo {
  aid: number;
  title: string;
  desc?: string;
  owner: { mid: number };
  pages: { page: number; cid: number; duration: number; part: string }[];
}

export class BilibiliService {
  private static async fetchWithCookie(url: string, params: Record<string, any> = {}) {
    const queryString = new URLSearchParams(params).toString();
    const fullUrl = `${url}?${queryString}`;
    console.log('【VideoAIGuard】[BilibiliService] Fetching URL:', fullUrl);

    const response = await fetch(fullUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer': 'https://www.bilibili.com/'
      },
      credentials: 'include'
    });

    const data = await response.json();
    if (data.code !== 0) {
      console.log('【VideoAIGuard】[BilibiliService] Error:', data.message);
      throw new Error(data.message);
    }
    return data.data;
  }

  public static async getVideoInfo(bvid: string): Promise<VideoInfo> {
    console.log('【VideoAIGuard】[BilibiliService] Getting video info');
    const data = await this.fetchWithCookie(
      'https://api.bilibili.com/x/web-interface/view',
      { bvid: bvid }
    );
    console.log('【VideoAIGuard】[BilibiliService] Video info result:', data);
    return data;
  }

  /** 详情最外层的 cid 属于 P1，当前 P 必须从 pages 匹配。 */
  public static resolveVideoPart(bvid: string, page: number, video: VideoInfo): VideoPart {
    const part = video.pages.find(item => item.page === page);
    if (!part || !Number.isSafeInteger(part.cid) || part.cid <= 0) {
      throw new Error(`未找到 ${bvid} 的 P${page}`);
    }
    const title = video.pages.length > 1 && part.part && part.part !== video.title
      ? `${video.title} - ${part.part}`
      : video.title;
    return { bvid, page, cid: String(part.cid), duration: part.duration, title };
  }

  public static async getComments(bvid: string) {
    console.log('【VideoAIGuard】[BilibiliService] Getting comments');
    const data = await this.fetchWithCookie(
      'https://api.bilibili.com/x/v2/reply',
      { oid: bvid, type: 1 }
    );
    console.log('【VideoAIGuard】[BilibiliService] Comments result:', data);
    return data;
  }

  /** 用户主动标注但原组件缺少原文时，查询该评论的正文和身份。 */
  public static async getCommentDetails(aid: string, replyId: string, rootId?: string): Promise<CommentIdentity> {
    const data = await this.fetchWithCookie('https://api.bilibili.com/x/v2/reply/detail', {
      type: 1, oid: aid, root: rootId ?? replyId,
    });
    const candidates: Parameters<typeof readReplyIdentity>[0][] = [data?.root, ...(data?.root?.replies ?? data?.replies ?? [])];
    for (const reply of candidates) {
      const identity = readReplyIdentity(reply, true);
      if (identity.replyId === replyId && identity.uid) return identity;
    }
    throw new Error('评论详情缺少匹配的作者 UID');
  }

  /** 客户端举报评论时轻量化获取作者粉丝数（用于共享白名单防误伤）。 */
  public static async getUserFollowerCount(uid: string): Promise<number | undefined> {
    try {
      const data = await this.fetchWithCookie('https://api.bilibili.com/x/relation/stat', { vmid: uid });
      return typeof data?.follower === 'number' && Number.isSafeInteger(data.follower) && data.follower >= 0
        ? data.follower
        : undefined;
    } catch {
      return undefined;
    }
  }

  public static async getTopComments(bvid: string) {
    console.log('【VideoAIGuard】[BilibiliService] Getting top comments');
    try {
      const data = await this.fetchWithCookie(
        'https://api.bilibili.com/x/v2/reply',
        { oid: bvid, type: 1}
      );
      const top_replies = data?.top_replies || null;
      const topComment = top_replies ? (top_replies[0]?.content || null) : null;
      console.log('【VideoAIGuard】[BilibiliService] Top comments result:', topComment);
      return topComment;
    } catch (error) {
      console.warn('【VideoAIGuard】[BilibiliService] Failed to get top comments:', error);
      return null;
    }
  }

  public static async getPlayerInfo(bvid: string, cid: string) {
    console.log('【VideoAIGuard】[BilibiliService] Getting player info');
    const params = { bvid: bvid, cid: cid};
    const signedParams = await WbiUtils.encWbi(params);
    const data = await this.fetchWithCookie(
      'https://api.bilibili.com/x/player/wbi/v2',
      signedParams
    );
    console.log('【VideoAIGuard】[BilibiliService] Player info result:', data);
    return data;
  }

  public static async getCaptions(url: string) {
    console.log('【VideoAIGuard】[BilibiliService] Getting captions from URL:', url);
    const response = await fetch(url);
    const data = await response.json();
    console.log('【VideoAIGuard】[BilibiliService] Captions result:', data);
    return data;
  }

  /**
   * 获取UP主信息
   * @param uid UP主的UID
   * @returns UP主信息，包含uid和name
   */
  public static async getUpInfo(uid: string) {
    console.log('【VideoAIGuard】[BilibiliService] Getting UP info');
    const params = { mid: uid };
    const signedParams = await WbiUtils.encWbi(params);
    const data = await this.fetchWithCookie(
      'https://api.bilibili.com/x/space/wbi/acc/info',
      signedParams
    );
    console.log('【VideoAIGuard】[BilibiliService] UP info result:', data);
    return {
      uid: data.mid.toString(),
      name: data.name
    };
  }

  /**
   * 低频查询 B 站空间接口，检查目标 UID 是否带有官方「疑为 AI 账号」提示（sys_notice.id === 78）。
   * 遇 -352 / -799 / -412 或 HTTP 412 / 429 返回 rate_limited，交由调用方立即熔断暂停。
   */
  public static async checkOfficialAiAccount(uid: string): Promise<OfficialAiCheckOutcome> {
    try {
      const signedParams = await WbiUtils.encWbi({ mid: uid, ...SPACE_DM_PARAMS });
      const query = new URLSearchParams(
        Object.entries(signedParams).map(([key, value]) => [key, String(value)]),
      ).toString();
      const response = await fetch(`https://api.bilibili.com/x/space/wbi/acc/info?${query}`, {
        method: 'GET',
        credentials: 'include',
        signal: AbortSignal.timeout(6_000),
      });
      if (response.status === 412 || response.status === 429) return 'rate_limited';
      if (!response.ok) return 'error';
      const payload = await response.json().catch(() => null) as {
        code?: number;
        data?: {
          level?: number;
          sys_notice?: { id?: number; content?: string } | null;
        };
      } | null;
      if (!payload || typeof payload.code !== 'number') return 'error';
      if (payload.code === -352 || payload.code === -799 || payload.code === -412) return 'rate_limited';
      if (payload.code !== 0 || !payload.data) return 'error';
      // 满级用户受白名单保护，即使带有提示也不触发自动屏蔽
      if (typeof payload.data.level === 'number' && payload.data.level >= 6) return 'normal';
      const notice = payload.data.sys_notice;
      const isAi = notice?.id === BILIBILI_OFFICIAL_AI_NOTICE_ID
        || (typeof notice?.content === 'string' && notice.content.includes('AI账号'));
      return isAi ? 'ai' : 'normal';
    } catch {
      return 'error';
    }
  }

  /**
   * 获取视频流信息
   * @param bvid 视频的BVID
   * @param cid 视频的CID
   * @returns 视频流信息，包含播放地址等
   */
  public static async getPlayUrl(bvid: string, cid: string) {
    console.log('【VideoAIGuard】[BilibiliService] Getting video url');
    const params = { bvid: bvid, cid: cid, fnval: 16 };
    const signedParams = await WbiUtils.encWbi(params);
    const data = await this.fetchWithCookie(
      'https://api.bilibili.com/x/player/wbi/playurl',
      signedParams
    );
    console.log('【VideoAIGuard】[BilibiliService] video url result:', data);
    return data;
  }

  /**
   * AV号转BV号的本地算法实现
   * @param avid AV号（可以是数字字符串或带av前缀的字符串）
   * @returns BV号字符串
   */
  public static convertAvToBv(avid: string): string {
    // 算法常量
    const table = [...'FcwAPNKTMug3GV5Lj7EJnHpWsx4tb8haYeviqBz6rkCy12mUSDQX9RdoZf'];
    const base = BigInt(table.length);
    const rangeLeft = 1n;
    const rangeRight = 2n ** 51n;
    const xor = 23442827791579n;

    let num = avid;

    // 处理字符串输入，移除av前缀
    if (typeof num === 'string') {
      num = num.replace(/^[Aa][Vv]/u, '');
    }

    // 转换为bigint
    let numBigInt: bigint;
    try {
      numBigInt = BigInt(num);
    } catch (error) {
      throw new Error(`Invalid AV number: ${avid}`);
    }

    // 验证输入类型和范围
    if (!Number.isInteger(Number(num)) && typeof numBigInt !== 'bigint') {
      throw new Error(`Invalid AV number: ${avid}`);
    }

    // 检查范围
    if (numBigInt < rangeLeft || numBigInt >= rangeRight) {
      throw new Error(`AV number out of range: ${avid}`);
    }

    // 执行转换算法
    numBigInt = (numBigInt + rangeRight) ^ xor;
    let result = [...'BV1000000000'];
    let i = 11;

    while (i > 2) {
      result[i] = table[Number(numBigInt % base)];
      numBigInt = numBigInt / base;
      i -= 1;
    }

    // 字符位置交换
    [result[3], result[9]] = [result[9], result[3]];
    [result[4], result[7]] = [result[7], result[4]];

    return result.join('');
  }
}
