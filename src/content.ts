import './utils/logger';
import { BilibiliService, type VideoPart } from './services/bilibili';
import { AIService } from './services/ai';
import { AI_SCRIPT_CRITERIA_VERSION } from './services/prompt';
import { WhitelistService } from './services/whitelist';
import { AudioService } from './services/audio';
import { CacheService } from './services/cache';
import { CloudCacheService } from './services/cloud-cache';
import { AiScriptCacheService } from './services/ai-script-cache';
import { AiScriptBadge } from './services/ai-script-badge';
import { isAutoSkipConfident } from './utils/ad-confidence';
import { normalizeErrorForUser } from './utils/errors';
import { sampleScriptText } from './utils/script-samples';
import { parseAiStyleScore } from './utils/script-result';
import { VideoCardAnnotator } from './services/video-card-annotator';
import { loadFeatureFlags } from './utils/feature-flags';
import { getVideoCardScenarios, isBilibiliVideoPage } from './utils/video-page';
import { isPageHydrated, whenPageHydrated } from './utils/page-hydration';

/** 广告检测和文案评分共用当前播放分 P 的上下文。 */
interface VideoRun {
  part: VideoPart;
  info: Awaited<ReturnType<typeof BilibiliService.getVideoInfo>>;
  signal: AbortSignal;
  getCaptions: () => Promise<VideoCaptions>;
}

// 新增：广告片段接口，用于支持交互状态
interface AdSegment {
  id: string;
  start: number;
  end: number;
  active: boolean; // true=绿色/跳过, false=灰色/不跳过
}

// 字幕条目
interface CaptionItem {
  content: string;
  from: number;
  to: number;
  location?: number;
}

interface VideoCaptions {
  items: CaptionItem[];
  textByIndex: Record<number, string>;
}

/** 优先读取 B 站字幕，缺少可用字幕时按设置走语音识别。 */
async function loadCaptionItems({ bvid, cid }: VideoPart, signal: AbortSignal): Promise<CaptionItem[]> {
  if (signal.aborted) return [];
  const playerInfo = await BilibiliService.getPlayerInfo(bvid, cid);
  if (signal.aborted) return [];

  const subtitle = playerInfo.subtitle?.subtitles?.[0];
  if (subtitle) {
    const { body }: { body: CaptionItem[] } = await BilibiliService.getCaptions('https:' + subtitle.subtitle_url);
    if (signal.aborted) return [];
    if (body.some(caption => caption.content.trim())) return body;
  }

  const { enableAudioTranscription } = await chrome.storage.local.get(['enableAudioTranscription']);
  if (signal.aborted || !enableAudioTranscription) return [];

  console.log('【VideoAIGuard】无可用字幕，开始语音识别');
  try {
    const playUrl = await BilibiliService.getPlayUrl(bvid, cid);
    if (signal.aborted) return [];
    const result = await AudioService.processAndTranscribeAudio(playUrl, { responseFormat: 'verbose_json' });
    if (signal.aborted || !result?.transcription.segments) return [];

    const items: CaptionItem[] = [];
    const seen = new Set<string>();
    for (const segment of result.transcription.segments) {
      const content = segment.text?.trim();
      if (!content || seen.has(content)) continue;
      seen.add(content);
      items.push({ content, from: segment.start ?? 0, to: segment.end ?? 0, location: 2 });
    }
    return items;
  } catch (error) {
    console.warn('【VideoAIGuard】音频识别失败:', error);
    throw new Error(normalizeErrorForUser(error, 'audio'));
  }
}

export interface AdDetectionJSON {
  exist: boolean;
  good_name: string[];
  index_lists: number[][];
}

/** 
 * 从回复中安全抽取 JSON，做类型兜底、索引区间清洗与合并。
 * @param raw  LLM 原始回复（可能带说明/反引号/中文引号）
 * @param captionsLength  字幕条目数，用于索引边界修正
 */
export function parseAdResult(raw: string, captionsLength = 0): AdDetectionJSON {
  const EMPTY: AdDetectionJSON = { exist: false, good_name: [], index_lists: [] };
  if (!raw || typeof raw !== "string") return EMPTY;

  // 去掉代码块包裹 + 捕获最大花括号块
  let s = raw.trim()
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```/g, ""))
    .replace(/^[\s\S]*?({[\s\S]*})[\s\S]*$/m, "$1")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"') // 中文/弯引号 -> "
    .replace(/[\u2018\u2019\u2032]/g, "'");

  let obj: any = null;
  try {
    obj = JSON.parse(s);
  } catch {
    const match = raw.match(/{[\s\S]*}/);
    if (match) {
      const cand = match[0]
        .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
        .replace(/[\u2018\u2019\u2032]/g, "'");
      try { obj = JSON.parse(cand); } catch { obj = null; }
    }
  }
  if (!obj || typeof obj !== "object") return EMPTY;

  const out: AdDetectionJSON = {
    exist: typeof obj.exist === "boolean" ? obj.exist : false,
    good_name: Array.isArray(obj.good_name) ? (obj.good_name as unknown[]).filter((x: unknown) => typeof x === "string") as string[] : [],
    index_lists: Array.isArray(obj.index_lists) ? obj.index_lists : []
  };

  // 索引清洗：二维整型区间，边界修正，排序合并
  const N = Math.max(0, captionsLength | 0);
  const cleaned: number[][] = [];
  for (const seg of out.index_lists) {
    if (!Array.isArray(seg) || seg.length !== 2) continue;
    let [a, b] = seg;
    if (typeof a !== "number" || typeof b !== "number") continue;
    a = Math.max(0, Math.floor(a));
    b = Math.max(0, Math.floor(b));
    if (N > 0) { a = Math.min(a, N - 1); b = Math.min(b, N - 1); }
    if (a > b) [a, b] = [b, a];
    cleaned.push([a, b]);
  }
  cleaned.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const merged: number[][] = [];
  for (const seg of cleaned) {
    if (!merged.length || seg[0] > merged[merged.length - 1][1] + 1) {
      merged.push([seg[0], seg[1]]);
    } else {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], seg[1]);
    }
  }
  out.index_lists = merged;

  // 没有有效片段则强制 exist=false
  if (!out.index_lists.length && out.exist === true) {
    out.exist = false;
  }
  return out;
}

class AdDetector {
  private static readonly PLAYER_SELECTOR = '.bpx-player-container, #bilibili-player, .bilibili-player-area';
  public static adDetectionResult: string | null = null; // 状态存储
  private static adTimeRanges: number[][] = []; // 存储广告时间段 (仅包含active=true的，兼容旧逻辑)
  private static adSegments: AdSegment[] = []; // 新增：存储详细的广告片段状态 (支持交互)
  private static validIndexLists: number[][] = []; // 存储原始广告索引区间
  private static userModifiedSegments: boolean = false; // 用户是否手动调整过广告区间
  private static activeRun: VideoRun | null = null;
  private static playerControls: { hasAd: boolean; autoSkip: boolean } | null = null;
  private static mediaRevisions = new WeakMap<HTMLVideoElement, number>();
  private static renderedMedia: { part: VideoPart; video: HTMLVideoElement; src: string; revision: number } | null = null;
  private static autoSkipVideo: HTMLVideoElement | null = null;
  private static timeUpdateListener: (() => void) | null = null; // 用于存储 timeupdate 监听器的引用
  private static adMarkerLayer: HTMLElement | null = null; // 添加标记层引用
  private static skipNotificationElement: HTMLElement | null = null; // 跳过提示元素引用
  private static readonly BUTTONS_COLLAPSED_KEY = 'adButtonsCollapsed';
  private static buttonContainer: HTMLElement | null = null;
  // 持久化记忆收起/展开状态，跨视频、分 P 与刷新保持一致。
  private static buttonsCollapsed = false;
  private static buttonsCollapsedLoaded = false;
  private static syncCollapsedButtonsUi: (() => void) | null = null;
  private static skipNotificationTimeout: number | null = null; // 跳过提示的延时器

  /** 从本地存储加载按钮收起状态（只初始化一次），加载后若按钮已挂载则立即刷新 UI。 */
  public static initButtonsCollapsedState(): void {
    if (this.buttonsCollapsedLoaded) return;
    this.buttonsCollapsedLoaded = true;
    void chrome.storage.local.get([this.BUTTONS_COLLAPSED_KEY]).then((stored) => {
      const next = stored[this.BUTTONS_COLLAPSED_KEY] === true;
      if (this.buttonsCollapsed !== next) {
        this.buttonsCollapsed = next;
        this.syncCollapsedButtonsUi?.();
      }
    }).catch(() => {});
  }

  /** 响应其他标签页对按钮收起状态的修改。 */
  public static setButtonsCollapsedFromStorage(collapsed: boolean): void {
    this.buttonsCollapsedLoaded = true;
    if (this.buttonsCollapsed === collapsed) return;
    this.buttonsCollapsed = collapsed;
    this.syncCollapsedButtonsUi?.();
  }

  /** 公开获取当前广告时间段（供消息处理器外部访问） */
  public static getAdTimeRanges(): number[][] {
    return this.adTimeRanges;
  }

  /** 公开获取用户是否手动修改过区间（供消息处理器外部访问） */
  public static getUserModifiedSegments(): boolean {
    return this.userModifiedSegments;
  }

  /**
   * 从URL中提取BV号的通用方法
   * @param url 可选，指定URL。如果不提供则使用当前页面URL
   * @returns BV号字符串，找不到时抛出异常
   */
  public static getBvidFromUrl(url?: string): string {
    const targetUrl = url || window.location.href;

    // 先尝试从路径中匹配
    const pathMatch = targetUrl.match(/BV[\w]+/);
    if (pathMatch) return pathMatch[0];

    // 从路径中匹配av号
    const avMatch = targetUrl.match(/av(\d+)/);
    if (avMatch) {
      const avNumber = avMatch[1];
      // 将av号转换为BV号
      return BilibiliService.convertAvToBv(avNumber);
    }

    // 如果路径中没有，尝试从查询参数中获取
    try {
      const urlObj = new URL(targetUrl);
      const bvid = urlObj.searchParams.get('bvid');
      if (bvid) return bvid;
    } catch (error) {
      throw new Error(normalizeErrorForUser('接口地址无效', 'detection'));
    }

    throw new Error(normalizeErrorForUser('未找到视频ID', 'detection'));
  }

  public static clear(leftVideoPage = false) {
    this.activeRun = null;
    this.playerControls = null;
    if (leftVideoPage) this.renderedMedia = null;
    // 重置所有静态变量
    this.adDetectionResult = null;
    this.adTimeRanges = [];
    this.adSegments = []; // 重置片段
    this.validIndexLists = [];
    this.userModifiedSegments = false;

    this.clearPlayerControls();
  }

  private static clearPlayerControls(): void {
    this.removeSkipButton();
    this.removeAdMarkers();
    this.removeSkipNotification();
    this.removeAutoSkipListener();
  }

  /**
   * 统一应用检测结果并初始化 UI（本地缓存、云端缓存、AI 检测三条路径共用）
   */
  private static async applyDetectionResult(
    run: VideoRun,
    result: { exist: boolean; goodName: string[]; adTimeRanges: number[][]; isDetectionConfident: boolean },
    source: 'local' | 'remote' | 'ai'
  ): Promise<void> {
    if (run.signal.aborted) return;
    const sourceLabel = source === 'local' ? '缓存' : source === 'remote' ? '云端' : '';
    const hasAd = result.exist && result.adTimeRanges.length > 0;

    if (hasAd) {
      this.initAdSegments(result.adTimeRanges);
      this.adDetectionResult = (this.adDetectionResult ? this.adDetectionResult + ' | ' : '')
        + `发现${result.adTimeRanges.length}处广告${sourceLabel ? `（${sourceLabel}）` : ''}：${
          result.adTimeRanges.map(([start, end]) => `${this.second2time(start)}~${this.second2time(end)}`).join(' | ')
        }`;
    } else {
      this.adDetectionResult = (this.adDetectionResult ? this.adDetectionResult + ' | ' : '')
        + `无广告内容${sourceLabel ? `（${sourceLabel}）` : ''}`;
      this.removeAutoSkipListener();
    }

    let autoSkip = false;
    if (hasAd && result.isDetectionConfident) {
      const { autoSkipAd } = await chrome.storage.local.get({ autoSkipAd: false });
      autoSkip = autoSkipAd;
    }
    if (run.signal.aborted || this.activeRun !== run) return;
    this.playerControls = { hasAd, autoSkip };
    this.syncPlayerControls();
  }

  /** 当前分 P 的结果随播放器重建重新挂载，区间数据保留在检测器中。 */
  public static syncPlayerControls(): void {
    const run = this.activeRun;
    const controls = this.playerControls;
    if (!run || run.signal.aborted || !controls) return;
    if (!isPageHydrated()) {
      void whenPageHydrated().then(() => this.syncPlayerControls());
      return;
    }

    const { part } = run;
    const previous = this.renderedMedia;
    const ready = (video: HTMLVideoElement): boolean =>
      video.readyState >= HTMLMediaElement.HAVE_METADATA && Number.isFinite(video.duration)
      && !(previous?.video === video && previous.part.cid !== part.cid && previous.src === video.currentSrc
        && previous.revision === (this.mediaRevisions.get(video) ?? 0))
      && (part.duration <= 0 || Math.abs(video.duration - part.duration) <= 2);
    const video = Array.from(document.querySelectorAll('video')).find(
      candidate => ready(candidate) && candidate.closest(this.PLAYER_SELECTOR)
    );
    if (!video) {
      if (this.buttonContainer || this.adMarkerLayer || this.autoSkipVideo) this.clearPlayerControls();
      return;
    }

    const player = video.closest(this.PLAYER_SELECTOR)!;
    const src = video.currentSrc;
    const revision = this.mediaRevisions.get(video) ?? 0;
    const mediaChanged = previous?.video !== video || previous.src !== src || previous.revision !== revision;
    if (mediaChanged) {
      this.clearPlayerControls();
    }
    this.renderedMedia = { part, video, src, revision };

    const controlBar = player.querySelector('.bpx-player-control-bottom');
    if ((this.buttonContainer?.parentElement ?? null) !== controlBar) {
      this.removeSkipButton();
      if (controlBar) this.createSkipButton(video, controlBar, run, controls.hasAd);
    }

    if (controls.hasAd) {
      const progressWrap = this.findProgressWrap(player);
      if ((this.adMarkerLayer?.parentElement ?? null) !== progressWrap) {
        this.removeAdMarkers();
        if (progressWrap) this.createAdMarkers(video, progressWrap, run.signal);
      }
    }

    if (controls.autoSkip && this.autoSkipVideo !== video) {
      this.setupAutoSkip(video);
    }
  }

  /** 分 P 时长可能相近，用媒体加载次数区分播放器复用的同一个元素。 */
  public static recordVideoMetadata(event: Event): void {
    if (event.target instanceof HTMLVideoElement) {
      this.mediaRevisions.set(event.target, (this.mediaRevisions.get(event.target) ?? 0) + 1);
    }
  }

  /**
   * 将 adTimeRanges (纯时间数组) 初始化为 adSegments (带状态的对象数组)
   */
  private static initAdSegments(timeRanges: number[][]) {
    this.adSegments = timeRanges.map((range, index) => ({
      id: `ad-seg-${Date.now()}-${index}`,
      start: range[0],
      end: range[1],
      active: true // 默认为激活状态
    }));
    // 同步回 adTimeRanges 确保一致
    this.syncAdTimeRanges();
  }

  /**
   * 根据 adSegments 的状态更新 adTimeRanges
   * 只有 active 为 true 的片段才会进入 adTimeRanges 被自动跳过
   */
  private static syncAdTimeRanges() {
    this.adTimeRanges = this.adSegments
      .filter(seg => seg.active)
      .map(seg => [seg.start, seg.end]);
      
    // 如果有自动跳过监听器，由于引用的 adTimeRanges 内容变了，逻辑会自动应用新范围
    // 但为了确保日志和状态正确，打印一下
    // console.log('【VideoAIGuard】同步广告区间:', this.adTimeRanges);
  }

  private static async persistAdSegmentsToCache() {
    const part = this.activeRun?.part;
    if (!part) return;
    const recordSource = this.userModifiedSegments ? 'user' : undefined;
    const isConfident = this.userModifiedSegments ? true : undefined;
    await CacheService.updateAdTimeRanges(part.bvid, part.cid, this.adTimeRanges, recordSource, isConfident);
  }

  public static async analyze(run: VideoRun) {
    const { part, info: videoInfo, signal } = run;
    const { bvid, cid, duration } = part;
    this.activeRun = run;
    try {
      const settings = await chrome.storage.local.get(['restrictedMode']);
      if (signal.aborted) return;

      let llmMeta = { provider: 'unknown', model: 'unknown' };
      await CacheService.cleanExpiredCache();
      const local = await CacheService.getDetectionResults(bvid, cid);
      if (signal.aborted) return;
      if (local.part && local.part.accuracy !== 'inaccurate') {
        await this.applyDetectionResult(run, local.part, 'local');
        return;
      }

      // 优先找当前 P；旧 BV 缓存仍可按原规则用于跳过。
      const remote = local.part ? undefined : await CloudCacheService.fetchRemoteCache(bvid, cid);
      if (signal.aborted) return;
      if (local.legacy && !local.part && !remote?.part) {
        await this.applyDetectionResult(run, local.legacy, 'local');
        return;
      }
      const record = remote?.part ?? remote?.legacy;
      if (record && record.accuracy !== 'inaccurate') {
        const isConfident = isAutoSkipConfident(record.adTimeRanges, duration);
        await CacheService.saveDetectionResult(
          bvid, remote?.part ? cid : undefined, record.exist, record.goodName, record.adTimeRanges,
          isConfident, 'remote', record.detectedAt, record.model, record.provider,
        );
        await this.applyDetectionResult(run, { ...record, isDetectionConfident: isConfident }, 'remote');
        return;
      }

      // 检查UP主是否在白名单中
      const isUPWhitelisted = await WhitelistService.isWhitelisted(videoInfo.owner.mid.toString());
      if (isUPWhitelisted) {
        console.log('【VideoAIGuard】当前UP主在白名单中，跳过广告检测');
        this.adDetectionResult = (this.adDetectionResult ? this.adDetectionResult + ' | ' : '') + 'UP主在白名单中，跳过检测';
        return;
      }

      const topComments = await BilibiliService.getTopComments(bvid);
      if (signal.aborted) return;
      const topComment = topComments?.message || null;
      const jumpUrls = topComments?.jump_url || null;
      let jumpUrlMessages: Record<string, Record<string, any>> = {};
      if (topComment && (!jumpUrls || Object.keys(jumpUrls).length === 0)) {
        jumpUrlMessages["置顶评论"] = {"是否有链接": false};
      }
      else if(jumpUrls) {
        for (const [jumpUrl, jumpUrlDict] of Object.entries(jumpUrls)) {
          if (typeof jumpUrlDict !== 'object' || jumpUrlDict === null || (jumpUrlDict as any)?.extra?.is_word_search === true) {
            jumpUrlMessages["置顶评论"] = {"是否为商品链接": false};
            continue;
          }
          const jumpUrlMessage: Record<string, any> = {};
          if((jumpUrlDict as any)?.extra?.goods_item_id || (jumpUrlDict as any)?.pc_url !== ""){
            jumpUrlMessage["是否为官方商品链接"] = true
          }
          else{
            jumpUrlMessage["是否为官方商品链接"] = false
          }
          if ((jumpUrlDict as any)?.app_name !== ""){
            jumpUrlMessage["平台名称"] = (jumpUrlDict as any).app_name;
          }
          if ((jumpUrlDict as any)?.title !== ""){
            jumpUrlMessage["链接标题"] = (jumpUrlDict as any).title;
          }
          jumpUrlMessages[jumpUrl] = jumpUrlMessage;
        }
      }

      // 检查是否开启限制模式
      const isRestrictedMode = settings.restrictedMode || false;
      console.log('【VideoAIGuard】限制模式状态:', isRestrictedMode ? '已开启' : '已关闭');
      let hasAdCondition = false;
      let good_name: string[] = [];
      if (isRestrictedMode) { 
        // TODO: 用户需要在此处添加广告预检测条件
        // 示例条件判断逻辑（用户可以根据需要修改）：
        for (const [jumpUrl, jumpUrlMessage] of Object.entries(jumpUrlMessages)){
          if (jumpUrlMessage["是否为官方商品链接"]) {
            hasAdCondition = true;
            const ad_text = "置顶评论：" + topComment + " 链接标题：" + jumpUrlMessage["链接标题"];
            try {
              const response = await AIService.extractProductName(ad_text, String(jumpUrlMessage['链接标题']));
              good_name.push(response);
              console.log('【VideoAIGuard】限制模式：成功提取商品名称:', response);
            } catch (error) {
              console.warn('【VideoAIGuard】限制模式：提取商品名称失败:', error);
              // 如果提取失败，使用原始链接标题作为商品名
              good_name.push(ad_text);
            }
          }
        }
        // 如果没有检测到广告条件，则直接返回
        if (signal.aborted) return;
        if (!hasAdCondition) {
          console.log('【VideoAIGuard】限制模式：未检测到广告条件，跳过大模型分析');
          this.adDetectionResult = (this.adDetectionResult ? this.adDetectionResult + ' | ' : '') + '未检测到广告条件';
          this.removeAutoSkipListener();
          // 保存无广告结果到缓存
          await CacheService.saveDetectionResult(bvid, cid, false, [], [], false);
          return;
        }
      }

      const { items, textByIndex: captions } = await run.getCaptions();
      if (signal.aborted) return;
      if (items.length === 0) {
        console.log('【VideoAIGuard】当前视频无可用字幕，跳过广告检测');
        this.adDetectionResult = (this.adDetectionResult ? this.adDetectionResult + ' | ' : '') + '当前视频无字幕，无法检测';
        return;
      }

      // 限制模式处理逻辑
      let rawResult;
      if (isRestrictedMode && hasAdCondition) {
        console.log('【VideoAIGuard】限制模式：检测到可能存在广告，调用大模型进行详细分析...');
        console.log('【VideoAIGuard】限制模式：预提取的商品名称:', good_name);
        const restrictResult = await AIService.detectAdRestricted({
          title: part.title,
          topComment: topComment,
          additionalMessages: jumpUrlMessages,
          captions: captions,
          goodNames: good_name
        });
        rawResult = restrictResult;
        llmMeta = { provider: restrictResult.provider, model: restrictResult.model };
      } else {
        // 正常模式：使用统一的captions数据进行AI分析
        console.log('【VideoAIGuard】开始AI广告检测分析...');
        const normalResult = await AIService.detectAd({
          title: part.title,
          topComment: topComment,
          additionalMessages: jumpUrlMessages,
          captions: captions
        });
        rawResult = normalResult;
        llmMeta = { provider: normalResult.provider, model: normalResult.model };
      }

      if (signal.aborted) return;
      // 处理可能的转义字符并解析 JSON
      let result;
      try {
        const rawText = rawResult.text;
        const cleanJson = typeof rawText === 'string'
          ? rawText
              .replace(/\/\/.*$/gm, '')    // 删除单行注释 //注释内容
              .replace(/\/\*[\s\S]*?\*\//g, '') // 删除多行注释 /* 注释内容 */
              .replace(/\s+/g, '')     // 删除所有空白字符
              .replace(/\\/g, '')
              .replace(/json/g, '')
              .replace(/```/g, '')
          : JSON.stringify(rawText);

        result = parseAdResult(cleanJson);

        // 验证返回数据格式
        if (typeof result.exist !== 'boolean' || !Array.isArray(result.index_lists)) {
          throw new Error(normalizeErrorForUser('返回数据格式错误', 'detection'));
        }

        // 验证 index_lists 格式
        if (result.exist && !result.index_lists.every((item: number[]) =>
          Array.isArray(item) && item.length === 2 &&
          typeof item[0] === 'number' && typeof item[1] === 'number'
        )) {
          throw new Error(normalizeErrorForUser('广告时间段格式错误', 'detection'));
        }

        console.log('【VideoAIGuard】AI分析完成，检测结果:', result);
      } catch (e) {
        console.warn('【VideoAIGuard】大模型返回数据JSON解析失败:', e);
        throw new Error(normalizeErrorForUser('AI返回数据格式错误', 'detection'));
      }

      if (result.exist) {
        // 过滤掉不合法的索引区间 (end < start)
        this.validIndexLists = result.index_lists.filter((item: number[]) => item[1] >= item[0]);
        // 过滤掉重复的索引区间
        this.validIndexLists = this.validIndexLists.filter((item: number[], index: number, self: number[][]) =>
          index === self.findIndex((t) => t[0] === item[0] && t[1] === item[1])
        );

        // 合并相交、相邻或间隔为1的广告索引区间
        let mergedIndexLists: number[][] = [];
        if (this.validIndexLists.length > 0) {
          const sortedLists = [...this.validIndexLists].sort((a, b) => a[0] - b[0]);
          mergedIndexLists.push([...sortedLists[0]]);
          for (let i = 1; i < sortedLists.length; i++) {
            const currentStart = sortedLists[i][0];
            const currentEnd = sortedLists[i][1];
            const lastMerged = mergedIndexLists[mergedIndexLists.length - 1];
            const lastMergedEnd = lastMerged[1];
            if (currentStart <= lastMergedEnd + 1) {
              lastMerged[1] = Math.max(lastMergedEnd, currentEnd);
            } else {
              mergedIndexLists.push([...sortedLists[i]]);
            }
          }
        }
        const second_lists = this.index2second(mergedIndexLists, items);

        const isDetectionConfident = isAutoSkipConfident(second_lists, duration);

        await CacheService.saveDetectionResult(bvid, cid, true, result.good_name || [], second_lists, isDetectionConfident, 'local', undefined, llmMeta.model, llmMeta.provider);

        // 异步上传云端缓存（不 await，不阻塞）；低置信度结果不上传，避免不可信的广告区间污染共享缓存
        if (isDetectionConfident) {
          void CloudCacheService.saveRemoteCache(part, {
            exist: true,
            goodName: result.good_name || [],
            adTimeRanges: second_lists,
            model: llmMeta.model,
            provider: llmMeta.provider,
            detectedAt: Date.now(),
            isDetectionConfident,
            accuracy: 'accurate',
            source: 'ai',
            version: 1,
          });
        }

        await this.applyDetectionResult(run, {
          exist: true,
          goodName: result.good_name || [],
          adTimeRanges: second_lists,
          isDetectionConfident,
        }, 'ai');

      } else {
        console.log('【VideoAIGuard】无广告内容');
        this.removeAutoSkipListener();

        await CacheService.saveDetectionResult(bvid, cid, false, [], [], false);

        // 同步调用 applyDetectionResult 确保反馈按钮被创建
        // 异步上传无广告结果到云端
        void CloudCacheService.saveRemoteCache(part, {
          exist: false,
          goodName: [],
          adTimeRanges: [],
          model: llmMeta.model,
          provider: llmMeta.provider,
          detectedAt: Date.now(),
          isDetectionConfident: false,
          accuracy: 'accurate',
          source: 'ai',
          version: 1,
        });
        await this.applyDetectionResult(run, {
          exist: false,
          goodName: [],
          adTimeRanges: [],
          isDetectionConfident: false,
        }, 'ai');
      }

    } catch (error) {
      if (signal.aborted) return;
      console.warn('【VideoAIGuard】AI分析失败:', error);
      this.adDetectionResult =
        (this.adDetectionResult ? this.adDetectionResult + ' | ' : '') +
        normalizeErrorForUser(error, 'detection');
      this.removeAutoSkipListener();
    }
  }

  // 等待进度条容器加载的方法
  private static findProgressWrap(player: Element): Element | null {
    // 尝试多个可能的选择器
    const selectors = [
      '.bpx-player-progress-wrap',
      '.bpx-player-progress',
      '.bilibili-player-video-progress-wrap',
      '.bilibili-player-video-progress'
    ];

    for (const selector of selectors) {
      const element = player.querySelector(selector);
      if (element) {
        return element;
      }
    }

    return null;
  }

  /**
   * 在当前播放器的进度条上创建可点击和拖动的广告区间。
   */
  private static createAdMarkers(videoElement: HTMLVideoElement, progressWrap: Element, signal: AbortSignal): void {
    // 创建广告标记层
    const adMarkerLayer = document.createElement('div');
    adMarkerLayer.className = 'ad-marker-layer10032'; // 添加唯一标识
    adMarkerLayer.style.cssText = `
      position: absolute;
      top: 7px;
      left: 0;
      width: 100%;
      height: 5px;
      pointer-events: none; 
      z-index: 30;
    `;

    // 保存标记层引用
    this.adMarkerLayer = adMarkerLayer;

    // 将广告标记层添加到进度条容器
    progressWrap.appendChild(adMarkerLayer);

    const updateMarkerVisual = (marker: HTMLElement, segment: AdSegment, duration: number) => {
      const startPercent = (segment.start / duration) * 100;
      const endPercent = (segment.end / duration) * 100;
      marker.style.left = `${startPercent}%`;
      marker.style.width = `${endPercent - startPercent}%`;
      marker.style.backgroundColor = segment.active ? '#ff6699' : '#808080'; // 粉色 / 灰色
      marker.style.opacity = segment.active ? '1' : '0.6';
    };

    // 为每个广告位置创建标记
    if (this.adSegments && this.adSegments.length > 0) {
      const duration = videoElement.duration || 1; // 防止除以0

      this.adSegments.forEach((segment) => {
        const marker = document.createElement('div');
        marker.className = 'ad-position-marker10032';
        marker.title = "点击切换跳过状态 | 拖动调整位置 | 边缘调整大小";
        // 初始样式
        marker.style.cssText = `
          position: absolute;
          top: -2px; /* 稍微大一点方便点击 */
          height: 200%; /* 增加点击区域高度 */
          border-radius: 1px;
          cursor: pointer;
          pointer-events: auto; /* 允许交互 */
          transition: background-color 0.2s;
          box-shadow: 0 0 1px rgba(0,0,0,0.5);
          min-width: 4px; /* 最小宽度 */
        `;
        
        // 设置初始位置和颜色
        updateMarkerVisual(marker, segment, duration);

        // 创建调整手柄 (左侧)
        const leftHandle = document.createElement('div');
        leftHandle.style.cssText = `position: absolute; left: -3px; top: 0; width: 6px; height: 100%; cursor: w-resize; z-index: 2;`;
        marker.appendChild(leftHandle);

        // 创建调整手柄 (右侧)
        const rightHandle = document.createElement('div');
        rightHandle.style.cssText = `position: absolute; right: -3px; top: 0; width: 6px; height: 100%; cursor: e-resize; z-index: 2;`;
        marker.appendChild(rightHandle);

        // 交互逻辑变量
        let startX = 0;
        let initialStart = 0;
        let initialEnd = 0;
        let isDragging = false;
        let mode: 'move' | 'resize-left' | 'resize-right' | null = null;

        // 鼠标按下事件
        const onMouseDown = (e: MouseEvent) => {
          e.preventDefault();
          e.stopPropagation(); // 防止触发进度条跳转
          startX = e.clientX;
          initialStart = segment.start;
          initialEnd = segment.end;
          isDragging = false; // 初始假设为点击，如果移动了则改为拖拽

          // 判断点击位置确定模式
          if (e.target === leftHandle) {
            mode = 'resize-left';
          } else if (e.target === rightHandle) {
            mode = 'resize-right';
          } else {
            mode = 'move';
            marker.style.cursor = 'grabbing';
          }

          document.addEventListener('mousemove', onMouseMove, { signal });
          document.addEventListener('mouseup', onMouseUp, { signal });
        };

        const onMouseMove = (e: MouseEvent) => {
          if (!mode) return;

          const deltaX = e.clientX - startX;
          // 只有移动超过一定距离才视为拖拽
          if (Math.abs(deltaX) > 2) {
            isDragging = true;
          }

          // 计算像素到秒的转换
          const rect = adMarkerLayer.getBoundingClientRect();
          if (rect.width === 0) return;
          const deltaSeconds = (deltaX / rect.width) * duration;

          if (mode === 'move') {
            // 移动：同时改变 start 和 end，保持时长不变
            let newStart = initialStart + deltaSeconds;
            let newEnd = initialEnd + deltaSeconds;
            const len = initialEnd - initialStart;

            // 边界检查
            if (newStart < 0) { newStart = 0; newEnd = len; }
            if (newEnd > duration) { newEnd = duration; newStart = duration - len; }

            segment.start = newStart;
            segment.end = newEnd;

          } else if (mode === 'resize-left') {
            // 左侧调整：改变 start
            let newStart = initialStart + deltaSeconds;
            // 限制：不能小于0，不能大于当前end
            if (newStart < 0) newStart = 0;
            if (newStart > segment.end - 0.5) newStart = segment.end - 0.5; // 保持最小间隔
            segment.start = newStart;

          } else if (mode === 'resize-right') {
            // 右侧调整：改变 end
            let newEnd = initialEnd + deltaSeconds;
            // 限制：不能小于当前start，不能大于duration
            if (newEnd > duration) newEnd = duration;
            if (newEnd < segment.start + 0.5) newEnd = segment.start + 0.5;
            segment.end = newEnd;
          }

          // 实时更新UI
          updateMarkerVisual(marker, segment, duration);
        };

        const onMouseUp = (_e: MouseEvent) => {
          document.removeEventListener('mousemove', onMouseMove);
          document.removeEventListener('mouseup', onMouseUp);
          marker.style.cursor = 'pointer';

          if (!isDragging) {
            // 如果没有发生拖拽，则视为点击，切换激活状态
            segment.active = !segment.active;
            updateMarkerVisual(marker, segment, duration);
            console.log(`【VideoAIGuard】切换广告段状态: ${segment.active ? '开启' : '关闭'}`);
            // 点击切换状态也视为用户修正
            AdDetector.userModifiedSegments = true;
          } else {
             console.log(`【VideoAIGuard】调整广告段完成: ${this.second2time(segment.start)} - ${this.second2time(segment.end)}`);
             // 标记为用户手动修改
             AdDetector.userModifiedSegments = true;
          }
          
          mode = null;
          // 操作结束后，同步数据到 adTimeRanges，这会立即影响 autoSkip 逻辑
          this.syncAdTimeRanges();
          void this.persistAdSegmentsToCache();
        };

        marker.addEventListener('mousedown', onMouseDown);
        adMarkerLayer.appendChild(marker);
      });
    }

    console.log('【VideoAIGuard】已创建交互式广告标记层');
  }
  
  private static removeAdMarkers(): void {
    this.adMarkerLayer?.remove();
    this.adMarkerLayer = null;
  }

  // 创建跳过提示按钮的方法
  private static createSkipNotification(videoElement: HTMLVideoElement, message: string, rangeKey: string, skippedRanges: Set<string>, adRange: number[]): void {
    // 移除已有的提示
    this.removeSkipNotification();

    // 绑定到视频播放器主容器（整个播放器区域，确保即使进度条未激活也能显示）
    const playerContainer = videoElement.closest(this.PLAYER_SELECTOR);
    if (!playerContainer) {
      console.warn('【VideoAIGuard】未找到播放器容器');
      return;
    }

    // 创建提示按钮元素
    const notification = document.createElement('button');
    notification.className = 'skip-notification10032';
    notification.textContent = `${message}`;

    notification.style.cssText = `
      position: absolute;
      right: 24px;
      bottom: 60px;
      background: rgba(0, 0, 0, 0.8);
      color: white;
      padding: 0 12px;
      border-radius: 6px;
      font-size: 13px;
      font-weight: bold;
      z-index: 10000;
      border: 2px solid rgba(255, 255, 255, 0.3);
      cursor: pointer;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
      white-space: nowrap;
      height: 32px;
      line-height: 32px;
    `;

    // 添加悬停效果
    notification.addEventListener('mouseenter', () => {
      notification.style.background = 'rgba(255, 255, 255, 0.2)';
      notification.style.borderColor = 'rgba(255, 255, 255, 0.6)';
    });

    notification.addEventListener('mouseleave', () => {
      notification.style.background = 'rgba(0, 0, 0, 0.8)';
      notification.style.borderColor = 'rgba(255, 255, 255, 0.3)';
    });

    // 点击事件：根据当前时间和跳过状态判断执行不同操作
    notification.addEventListener('click', () => {
      const currentTime = videoElement.currentTime;
      const [start, end] = adRange;
      const isAlreadySkipped = skippedRanges.has(rangeKey);

      if (!isAlreadySkipped && currentTime < start) {
        // 情况1：广告还未跳过且当前时间在广告开始前，取消跳过这一段广告
        skippedRanges.add(rangeKey);
        console.log(`【VideoAIGuard】用户选择不跳过广告: ${rangeKey}`);
      } else if (isAlreadySkipped && currentTime > end - 1) {
        // 情况2：广告已跳过且当前时间在广告结束前1秒后，跳转到广告区间开头
        videoElement.currentTime = Math.max(start - 1, 0);
        console.log(`【VideoAIGuard】用户选择跳回广告开始位置: ${this.second2time(start)}`);
      } else {
        // 其他情况：取消跳过当前广告
        skippedRanges.add(rangeKey);
        console.log(`【VideoAIGuard】用户选择不跳过当前广告: ${rangeKey}`);
      }

      // 移除提示按钮
      this.removeSkipNotification();
    });

    // 保存引用
    this.skipNotificationElement = notification;

    // 添加到播放器容器
    playerContainer.appendChild(notification);

    // 设置5秒后自动移除（默认显示时间）
    this.skipNotificationTimeout = window.setTimeout(() => {
      this.removeSkipNotification();
    }, 5000);

    console.log('【VideoAIGuard】已创建跳过提示按钮，将在5秒后自动消失');
  }

  // 移除跳过提示的方法
  private static removeSkipNotification(): void {
    // 清理延时器
    if (this.skipNotificationTimeout) {
      clearTimeout(this.skipNotificationTimeout);
      this.skipNotificationTimeout = null;
    }

    if (this.skipNotificationElement) {
      this.skipNotificationElement.remove();
      this.skipNotificationElement = null;
    }
    // 同时清理可能存在的其他提示元素
    document.querySelectorAll('.skip-notification10032').forEach(element => {
      element.remove();
    });
  }



  private static index2second(indexLists: number[][], captions: CaptionItem[]) {
    // 直接生成时间范围列表
    const time_lists = indexLists.map(list => {
      const start = captions[list[0]]?.from || 0;
      const end = captions[list[list.length - 1]]?.to || 0;
      return [start, end];
    });
    return time_lists;
  }

  private static second2time(seconds: number): string {
    const hour = Math.floor(seconds / 3600);
    const min = Math.floor((seconds % 3600) / 60);
    const sec = Math.floor(seconds % 60);
    return `${hour > 0 ? hour + ':' : ''}${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  }

  private static createSkipButton(videoElement: HTMLVideoElement, controlBar: Element, { part, signal }: VideoRun, hasAd: boolean) {
    // 创建按钮容器（抬高间距，避开 B 站高能进度条及右侧图钉图标）
    const buttonContainer = document.createElement('div');
    buttonContainer.className = 'button-container10032';
    buttonContainer.style.cssText = `
      position: absolute;
      right: 14px;
      bottom: 100%;
      margin-bottom: 20px;
      display: flex;
      align-items: center;
      gap: 6px;
      z-index: 10000;
    `;

    // 三个按钮共用悬停、键盘焦点和按压动效。容器空白处的点击交给播放器处理。
    const styles = document.createElement('style');
    styles.textContent = `
      .button-container10032 { pointer-events: none; }
      .button-container10032 > button {
        pointer-events: auto;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
        height: 30px;
        margin: 0;
        padding: 0 11px;
        border: 1px solid rgba(255, 255, 255, 0.22);
        border-radius: 7px;
        background: rgba(18, 20, 26, 0.78);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        color: rgba(255, 255, 255, 0.86);
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
        font-size: 12.5px;
        font-weight: 600;
        line-height: 1;
        letter-spacing: 0.01em;
        white-space: nowrap;
        cursor: pointer;
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.28);
        transition: all .2s ease;
      }
      .button-container10032 > .skip-ad-button10032 {
        color: #ffffff;
      }
      .button-container10032 > .toggle-ad-buttons10032 {
        width: 30px;
        padding: 0;
      }
      .button-container10032 > .toggle-ad-buttons10032 svg {
        width: 14px;
        height: 14px;
        display: block;
        flex-shrink: 0;
      }
      .button-container10032 > button:is(:hover, :focus-visible) {
        background-color: rgba(255, 255, 255, 0.22);
        border-color: rgba(255, 255, 255, 0.55);
        color: #ffffff;
        outline: none;
      }
      .button-container10032 > .feedback-button10032:is(:hover, :focus-visible) {
        background-color: rgba(255, 102, 153, 0.85);
        border-color: rgba(255, 160, 192, 0.85);
      }
      .button-container10032 > .feedback-button10032.is-submitted,
      .button-container10032 > .feedback-button10032.is-submitted:is(:hover, :focus-visible) {
        background-color: rgba(34, 197, 94, 0.88);
        border-color: rgba(134, 239, 172, 0.85);
        color: #ffffff;
      }
      .button-container10032 > button:active { transform: scale(.96); }
      .button-container10032 > button[inert] {
        pointer-events: none;
        visibility: hidden;
        opacity: 0;
        transform: translateX(6px);
      }
      @media (prefers-reduced-motion: reduce) {
        .button-container10032 > button { transition: none; transform: none !important; }
      }
    `;
    buttonContainer.appendChild(styles);

    // 创建手动跳过按钮，检测到广告时才挂载。
    const skipButton = document.createElement('button');
    skipButton.type = 'button';
    skipButton.className = 'skip-ad-button10032';
    skipButton.textContent = '跳过广告';

    // 反馈按钮默认报告检测不准，用户调整过广告区间后则提交修正结果。
    const feedbackButton = document.createElement('button');
    feedbackButton.type = 'button';
    feedbackButton.className = 'feedback-button10032';
    feedbackButton.title = '点击反馈此检测结果不准确';
    feedbackButton.textContent = '反馈';
    let showingFeedback = false;
    feedbackButton.addEventListener('click', () => {
      if (signal.aborted || showingFeedback) return;
      const isUserModified = this.userModifiedSegments;
      showingFeedback = true;
      feedbackButton.textContent = isUserModified ? '✓ 已记录修正' : '✓ 已记录反馈';
      feedbackButton.classList.add('is-submitted');
      setTimeout(() => {
        showingFeedback = false;
        feedbackButton.textContent = '反馈';
        feedbackButton.classList.remove('is-submitted');
      }, 2000);

      void this.saveAdFeedback(part, this.adTimeRanges, isUserModified).catch(error => {
        console.warn('【VideoAIGuard】反馈后台同步失败', error);
      });
    });

    // 收起时保留切换按钮，使用内联 SVG 保证跨平台像素级居中对齐。
    const toggleButton = document.createElement('button');
    toggleButton.type = 'button';
    toggleButton.className = 'toggle-ad-buttons10032';

    const createToggleIcon = (collapsed: boolean): SVGSVGElement => {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('aria-hidden', 'true');
      if (collapsed) {
        for (const cx of ['3.5', '8', '12.5']) {
          const dot = document.createElementNS(ns, 'circle');
          dot.setAttribute('cx', cx);
          dot.setAttribute('cy', '8');
          dot.setAttribute('r', '1.35');
          dot.setAttribute('fill', 'currentColor');
          svg.appendChild(dot);
        }
      } else {
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', 'M4.2 4.2L11.8 11.8M11.8 4.2L4.2 11.8');
        path.setAttribute('stroke', 'currentColor');
        path.setAttribute('stroke-width', '1.8');
        path.setAttribute('stroke-linecap', 'round');
        svg.appendChild(path);
      }
      return svg;
    };

    this.initButtonsCollapsedState();
    const updateButtons = () => {
      const collapsed = this.buttonsCollapsed;
      // inert 立即禁用点击和键盘聚焦，同时让 CSS 完成淡出动画并保留布局占位。
      skipButton.inert = feedbackButton.inert = collapsed;
      toggleButton.replaceChildren(createToggleIcon(collapsed));
      toggleButton.title = collapsed ? '展开按钮' : '收起按钮';
      toggleButton.setAttribute('aria-label', toggleButton.title);
      toggleButton.setAttribute('aria-expanded', String(!collapsed));
    };
    toggleButton.addEventListener('click', event => {
      event.stopPropagation();
      if (signal.aborted || this.buttonContainer !== buttonContainer) return;
      this.buttonsCollapsed = !this.buttonsCollapsed;
      updateButtons();
      void chrome.storage.local.set({ [this.BUTTONS_COLLAPSED_KEY]: this.buttonsCollapsed }).catch(() => {});
    });
    this.syncCollapsedButtonsUi = () => {
      if (this.buttonContainer === buttonContainer) updateButtons();
    };
    updateButtons();
    // 从左到右依次为跳过、反馈、收起/展开。未检测到广告时仍可反馈漏检。
    if (hasAd) {
      buttonContainer.appendChild(skipButton);
    }
    buttonContainer.append(feedbackButton, toggleButton);
    controlBar.appendChild(buttonContainer);
    this.buttonContainer = buttonContainer;

    // 手动跳过允许提前 10 秒触发，自动跳过则要等到进入广告区间。
    if (hasAd) {
      skipButton.addEventListener('click', () => {
        const currentTime = videoElement.currentTime;
        console.log('【VideoAIGuard】当前时间:', currentTime);
        // 查找当前是否在某个活跃广告段内
        const adSegment = this.adTimeRanges.find(([start, end]) =>
          currentTime >= Math.max(start-10,0) && currentTime < end
        );

        if (adSegment) {
          videoElement.currentTime = adSegment[1]; // 跳到广告段结束时间
          console.log('【VideoAIGuard】跳转时间:',adSegment[1]);
        }
      });
    }

    console.log('【VideoAIGuard】已创建跳过按钮');
  }

  /** 同步点击时的广告区间，并在本地标记需要重新检测的结果。 */
  private static async saveAdFeedback(part: VideoPart, ranges: number[][], isUserModified: boolean): Promise<void> {
    const { bvid, cid } = part;
    const cache = await CacheService.getDetectionResults(bvid, cid);
    const cachedRecord = cache.part ?? cache.legacy;
    if (!isUserModified) void CacheService.markAsInaccurate(bvid, cid);

    await CloudCacheService.saveRemoteCache(part, {
      exist: ranges.length > 0,
      goodName: cachedRecord?.goodName || [],
      adTimeRanges: ranges,
      model: cachedRecord?.model || 'unknown',
      provider: cachedRecord?.provider || 'unknown',
      detectedAt: cachedRecord?.detectedAt || Date.now(),
      isDetectionConfident: cachedRecord?.isDetectionConfident ?? false,
      accuracy: isUserModified ? 'accurate' : 'inaccurate',
      source: cachedRecord?.recordSource || (isUserModified ? 'user' : 'ai'),
      version: 1,
    });
  }

  // 移除跳过按钮的方法
  private static removeSkipButton(): void {
    this.buttonContainer?.remove();
    this.buttonContainer = null;
    this.syncCollapsedButtonsUi = null;
  }

  // 设置自动跳过监听器的方法
  private static setupAutoSkip(videoElement: HTMLVideoElement) {
    // 确保移除旧监听器
    this.removeAutoSkipListener();

    // 用于记录已经跳过的广告区间和已显示提示的区间
    const skippedRanges = new Set<string>();
    const notifiedRanges = new Set<string>();
    let lastCheckTime = 0

    // 定义并保存 timeupdate 回调
    this.timeUpdateListener = () => {
      // 添加节流，每秒最多执行一次
      const now = Date.now();
      if (now - lastCheckTime >= 1000) {
        lastCheckTime = now;
        const currentTime = videoElement.currentTime;

        // 注意：adTimeRanges 现在是动态更新的，仅包含 active=true 的段
        for (const [start, end] of this.adTimeRanges) {
          // 生成当前区间的唯一标识 (使用时间组合，虽然可能变化，但在跳跃瞬间是稳定的)
          const rangeKey = `${start}-${end}`;

          // 检查是否即将进入广告区间（前3秒）
          const timeToAdStart = start - currentTime;
          if (timeToAdStart > 0 && timeToAdStart <= 3 && !notifiedRanges.has(rangeKey)) {
            // 显示即将跳过的提示按钮
            const message = `即将跳过广告 (点击取消跳过)`;
            this.createSkipNotification(videoElement, message, rangeKey, skippedRanges, [start, end]);
            notifiedRanges.add(rangeKey);
          }

          // 如果当前时间在广告区间内，且该区间还未被跳过
          if (currentTime >= start && currentTime < end && !skippedRanges.has(rangeKey)) {
              console.log(`【VideoAIGuard】检测到广告时间 ${this.second2time(start)}~${this.second2time(end)}，当前时间 (${currentTime}s)，准备跳过...`);

              // 目标时间略微超过广告结束时间，防止误差，并确保不超出视频总长
              const targetTime = Math.min(end + 0.1, videoElement.duration);
              videoElement.currentTime = targetTime;
              console.log(`【VideoAIGuard】已自动跳过到 ${this.second2time(targetTime)}`);

              // 将当前区间标记为已跳过
              skippedRanges.add(rangeKey);

              // 检查是否所有区间都已经跳过
              // 注意：如果用户动态开启了新区间，这个判断会在下一次循环中处理
              break;
          }
        }
      }
    };

    // 添加事件监听
    this.autoSkipVideo = videoElement;
    videoElement.addEventListener('timeupdate', this.timeUpdateListener);
    console.log("【VideoAIGuard】已添加 timeupdate 监听器用于自动跳过");
  }

  // 移除自动跳过监听器的方法
  private static removeAutoSkipListener() {
    const videoElement = this.autoSkipVideo;
    if (videoElement && this.timeUpdateListener) {
      this.autoSkipVideo = null;
      videoElement.removeEventListener('timeupdate', this.timeUpdateListener);
      console.log("【VideoAIGuard】已移除 timeupdate 监听器");
      this.timeUpdateListener = null;
    }
  }
}

/**
 * AI 感评分检测器：拉取字幕抽样（连同标题简介）交给 LLM 按 AI_SCRIPT_CRITERIA 评分，
 * 在视频信息行末尾显示「AI 感 xx/100」角标。
 * 与广告检测相互独立：评分失败不影响广告检测。
 * 判断通道跟随设置中的服务商——System One 走真概率阈值组合，其余走 prompt 整数评分。
 */
class AIScriptDetector {
  private static badge: AiScriptBadge | null = null;

  public static clear(): void {
    this.badge?.remove();
    this.badge = null;
  }

  /** 换视频或读到人工标注后，旧的异步评分流程不再更新页面。 */
  private static canScore(badge: AiScriptBadge): boolean {
    return this.badge === badge && !badge.hasManualLabel;
  }

  public static async analyze({ part, info: videoInfo, signal, getCaptions }: VideoRun) {
    const { bvid, cid, page } = part;
    const badge = new AiScriptBadge(part);
    this.badge = badge;
    try {
      const localLabel = await AiScriptCacheService.getManualLabel(part);
      if (!this.canScore(badge)) return;
      if (localLabel !== undefined) {
        badge.showLabel(localLabel);
        return;
      }
      const cached = await AiScriptCacheService.get(bvid, cid, page);
      if (!this.canScore(badge)) return;
      const remote = await CloudCacheService.fetchRemoteAIScript(part);
      if (!this.canScore(badge)) return;
      if (remote?.source === 'user') {
        badge.showLabel(remote.isAiScript);
        return;
      }

      const localScore = cached.part ?? (remote?.matchedPart ? undefined : cached.legacy);
      if (localScore) {
        badge.showScore(localScore.aiScore, localScore.provider, localScore.model, 'local');
        return;
      }

      if (remote?.source === 'ai') {
        const { record } = remote;
        badge.showScore(record.aiScore, record.provider, record.model, 'remote');
        if (remote.matchedPart) {
          await AiScriptCacheService.save(bvid, cid, {
            aiScore: record.aiScore,
            criteriaVersion: record.criteriaVersion,
            model: record.model,
            provider: record.provider,
            detectedAt: record.detectedAt,
            source: 'remote',
          });
        }
        return;
      }

      const { textByIndex } = await getCaptions();
      if (signal.aborted || !this.canScore(badge)) return;

      const sample = sampleScriptText(textByIndex);
      if (!sample) {
        console.log('【VideoAIGuard】AI 感评分：字幕内容为空，跳过');
        return;
      }

      console.log('【VideoAIGuard】开始 AI 感评分（标题+简介+字幕抽样）');
      const result = await AIService.detectAIScript({
        title: part.title,
        description: videoInfo.desc || '',
        sample,
      });

      if (!this.canScore(badge)) return;
      const score = parseAiStyleScore(result.text);
      if (score === null) throw new Error(normalizeErrorForUser('AI 感评分返回数据格式错误', 'detection'));

      const record = {
        aiScore: score,
        criteriaVersion: AI_SCRIPT_CRITERIA_VERSION,
        model: result.model,
        provider: result.provider,
        detectedAt: Date.now(),
        source: 'local' as const,
      };
      await AiScriptCacheService.save(bvid, cid, record);
      if (!this.canScore(badge)) return;

      // 异步上传云端共享（不 await，不阻塞显示）
      void CloudCacheService.saveRemoteAIScript(part, {
        aiScore: record.aiScore,
        criteriaVersion: record.criteriaVersion,
        model: record.model,
        provider: record.provider,
        detectedAt: record.detectedAt,
      });

      console.log('【VideoAIGuard】AI 感评分结果:', { score, provider: result.provider, model: result.model });
      if (this.canScore(badge)) badge.showScore(score, record.provider, record.model, 'ai');
    } catch (error) {
      if (signal.aborted) return;
      console.warn('【VideoAIGuard】AI 感评分失败:', error);
    }
  }

}

// 消息监听器：
chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.type === 'GET_AD_INFO') {
    void loadFeatureFlags().then((featureFlags) => {
      let bvid: string | null = null;
      try {
        bvid = AdDetector.getBvidFromUrl();
      } catch {
        bvid = null;
      }
      sendResponse({
        adInfo: featureFlags.enableAdDetection
          ? (AdDetector.adDetectionResult || '广告检测尚未完成')
          : '广告检测未开启',
        adTimeRanges: AdDetector.getAdTimeRanges(),
        userModified: AdDetector.getUserModifiedSegments(),
        bvid,
        timestamp: Date.now()
      });
    });
    return true;
  }
});

// 统一处理初次进入、同 BV 切 P、前进后退和自动连播的地址变化。
let lastUrl = '';
let refreshSequence = 0;
let activeRoute: { bvid: string; page: number; controller: AbortController } | null = null;
let videoInfoRequest: { bvid: string; info: ReturnType<typeof BilibiliService.getVideoInfo> } | undefined;

async function refreshVideoPage(force = false) {
  const url = location.href;
  if (!force && lastUrl === url) return;
  lastUrl = url;

  let route: { bvid: string; page: number } | undefined;
  if (isBilibiliVideoPage(url)) {
    const page = Number(new URL(url).searchParams.get('p') ?? 1);
    if (Number.isSafeInteger(page) && page > 0) {
      try {
        route = { bvid: AdDetector.getBvidFromUrl(url), page };
      } catch (error) {
        console.warn('【VideoAIGuard】无法识别当前视频:', error);
      }
    }
  }
  if (!force && activeRoute && route?.bvid === activeRoute.bvid && route.page === activeRoute.page) return;

  const sequence = ++refreshSequence;
  activeRoute?.controller.abort();
  if (activeRoute) {
    AdDetector.clear(!route);
    AIScriptDetector.clear();
  }
  activeRoute = null;
  const featureFlags = await loadFeatureFlags();
  if (sequence !== refreshSequence) return;
  if (!featureFlags.enableAdDetection && !featureFlags.enableAiScriptDetection) {
    if (!route) {
      videoInfoRequest = undefined;
      void VideoCardAnnotator.refresh();
    }
    return;
  }
  if (!route) {
    videoInfoRequest = undefined;
    if (getVideoCardScenarios(url).length > 0) void VideoCardAnnotator.refresh();
    return;
  }

  const { bvid, page } = route;
  const controller = new AbortController();
  const { signal } = controller;
  activeRoute = { ...route, controller };

  try {
    if (signal.aborted) return;
    if (videoInfoRequest?.bvid !== bvid) {
      videoInfoRequest = { bvid, info: BilibiliService.getVideoInfo(bvid) };
    }
    const request = videoInfoRequest;
    const info = await request.info;
    if (signal.aborted) return;
    const part = BilibiliService.resolveVideoPart(bvid, page, info);
    console.log(`【VideoAIGuard】当前分 P: ${bvid} P${page}（cid ${part.cid}）`);
    // 两个检测器各自检查缓存，首次需要字幕时才为当前分 P 启动共享请求。
    let captionsRequest: Promise<VideoCaptions> | undefined;
    const run: VideoRun = {
      part,
      info,
      signal,
      getCaptions: () => captionsRequest ??= loadCaptionItems(part, signal).then(items => ({
        items,
        textByIndex: Object.fromEntries(items.map((item, index) => [index, item.content])),
      })),
    };
    if (featureFlags.enableAdDetection) void AdDetector.analyze(run);
    else AdDetector.clear();
    if (featureFlags.enableAiScriptDetection) void AIScriptDetector.analyze(run);
  } catch (error) {
    if (signal.aborted) return;
    videoInfoRequest = undefined;
    AdDetector.adDetectionResult = normalizeErrorForUser(error, 'detection');
    console.warn('【VideoAIGuard】未能加载当前分 P:', error);
  }
}

let featureRefreshTimer: number | null = null;
let pendingVideoPageRefresh = false;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if ('adButtonsCollapsed' in changes) {
    AdDetector.setButtonsCollapsedFromStorage(changes.adButtonsCollapsed.newValue === true);
  }
  const videoFlagsChanged = 'enableExtension' in changes || 'enableAdDetection' in changes
    || 'enableAiDetection' in changes || 'enableAiScriptDetection' in changes;
  const cardLabelFlagsChanged = 'showAdCardLabel' in changes || 'showAiCardLabel' in changes;
  if (!videoFlagsChanged && !cardLabelFlagsChanged) return;
  if (videoFlagsChanged) pendingVideoPageRefresh = true;
  if (featureRefreshTimer !== null) return;
  featureRefreshTimer = window.setTimeout(() => {
    featureRefreshTimer = null;
    const shouldRefreshVideo = pendingVideoPageRefresh;
    pendingVideoPageRefresh = false;
    if (shouldRefreshVideo) void refreshVideoPage(true);
    void VideoCardAnnotator.refresh();
  }, 0);
});

function onVideoPageChange() {
  void refreshVideoPage();
  AdDetector.syncPlayerControls();
}

window.addEventListener('load', onVideoPageChange);
window.addEventListener('popstate', onVideoPageChange);
document.addEventListener('loadstart', onVideoPageChange, true);
document.addEventListener('loadedmetadata', event => {
  if (!(event.target instanceof HTMLVideoElement)) return;
  AdDetector.recordVideoMetadata(event);
  onVideoPageChange();
}, true);
AdDetector.initButtonsCollapsedState();
new MutationObserver(onVideoPageChange).observe(document, { subtree: true, childList: true });
onVideoPageChange();
