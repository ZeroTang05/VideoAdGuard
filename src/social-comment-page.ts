/**
 * 小红书与抖音页面主世界（MAIN world）网络拦截脚本。
 * 复用页面自身带签名的 XHR / Fetch 评论请求，在前端渲染前过滤黑名单评论，
 * 同时向扩展隔离世界派发评论元信息索引。
 */
import {
  SOCIAL_PROFILE_EVENT,
  extractDouyinProfileFromPayload,
} from './utils/profile-report';
import {
  SOCIAL_COMMENT_INDEX_EVENT,
  SOCIAL_COMMENT_RULES_EVENT,
  SocialCommentApiTarget,
  SocialCommentMeta,
  SocialCommentRules,
  detectSocialPlatform,
  filterDouyinCommentPayload,
  filterXhsCommentPayload,
  matchSocialCommentApi,
} from './utils/social-comments';

interface InterceptedRequestInfo {
  target: SocialCommentApiTarget;
  queryRootCommentId?: string;
  queryContentId?: string;
}

const DOUYIN_PROFILE_PATH = '/aweme/v1/web/user/profile/other';

interface FilteredCache {
  resolved: boolean;
  changed: boolean;
  text?: string;
  json?: unknown;
}

const platform = detectSocialPlatform(location.hostname);

if (platform) {
  let enabled = false;
  let blocked = new Set<string>();

  document.addEventListener(SOCIAL_COMMENT_RULES_EVENT, (event) => {
    try {
      const rules = JSON.parse((event as CustomEvent<string>).detail) as SocialCommentRules;
      enabled = Boolean(rules.enabled);
      blocked = new Set(Array.isArray(rules.authors) ? rules.authors : []);
    } catch (error) {
      console.warn('【VideoAIGuard】评论规则解析失败', error);
    }
  });

  /** 将提取到的评论元信息派发给隔离世界，供本机屏蔽与举报复核使用。 */
  const publishIndex = (items: SocialCommentMeta[]): void => {
    if (!items.length) return;
    document.dispatchEvent(new CustomEvent(SOCIAL_COMMENT_INDEX_EVENT, {
      detail: JSON.stringify({ items }),
    }));
  };

  /** 将抖音个人主页接口返回的只读账号画像派发给隔离世界，零修改响应体。 */
  const publishDouyinProfile = (payload: unknown): void => {
    const snapshot = extractDouyinProfileFromPayload(payload);
    if (!snapshot) return;
    document.dispatchEvent(new CustomEvent(SOCIAL_PROFILE_EVENT, {
      detail: JSON.stringify(snapshot),
    }));
  };

  const isDouyinProfileApi = (method: string, rawUrl: string): boolean => {
    if (platform !== 'douyin' || method.toUpperCase() !== 'GET') return false;
    if (!rawUrl.includes(DOUYIN_PROFILE_PATH)) return false;
    try {
      const url = new URL(rawUrl, location.href);
      return url.origin === 'https://www.douyin.com' && url.pathname.replace(/\/+$/, '') === DOUYIN_PROFILE_PATH;
    } catch {
      return false;
    }
  };

  /** 按平台执行评论响应过滤。 */
  const applyFilter = (payload: unknown, info: InterceptedRequestInfo) => {
    if (info.target.platform === 'xiaohongshu') {
      return filterXhsCommentPayload(payload, blocked, info.target.kind, info.queryRootCommentId);
    }
    return filterDouyinCommentPayload(payload, blocked, info.target.kind, info.queryContentId);
  };

  /** 保留原始 fetch Response 的地址与跳转元信息，兼容页面和其他扩展读取。 */
  const preserveResponseInfo = (replacement: Response, original: Response): Response => {
    for (const key of ['url', 'type', 'redirected'] as const) {
      Object.defineProperty(replacement, key, { value: original[key] });
    }
    const clone = replacement.clone.bind(replacement);
    Object.defineProperty(replacement, 'clone', { value: () => preserveResponseInfo(clone(), original) });
    return replacement;
  };

  const resolveRequestInfo = (method: string, rawUrl: string): InterceptedRequestInfo | null => {
    if (method.toUpperCase() !== 'GET') return null;
    // 快速路径预筛：非评论接口直接跳过 URL 解析，避免拖慢抖音/小红书高频视频流与埋点请求。
    if (!rawUrl.includes('/comment/')) return null;
    let url: URL;
    try {
      url = new URL(rawUrl, location.href);
    } catch {
      return null;
    }
    const target = matchSocialCommentApi(platform, url);
    if (!target) return null;
    return {
      target,
      queryRootCommentId: url.searchParams.get('root_comment_id') ?? undefined,
      queryContentId: url.searchParams.get('aweme_id') ?? url.searchParams.get('item_id') ?? undefined,
    };
  };

  // 1. 劫持 XMLHttpRequest（小红书与抖音网页端评论接口主通道）
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  const responseTextDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText');
  const responseDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'response');
  const targetMap = new WeakMap<XMLHttpRequest, InterceptedRequestInfo>();
  const profileXhrSet = new WeakSet<XMLHttpRequest>();

  XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
  ): void {
    const rawUrl = typeof url === 'string' ? url : String(url);
    const info = resolveRequestInfo(method, rawUrl);
    if (info) targetMap.set(this, info);
    else targetMap.delete(this);

    if (isDouyinProfileApi(method, rawUrl)) profileXhrSet.add(this);
    else profileXhrSet.delete(this);

    // 原样透传参数个数与值，避免向 3 参数调用强行补 null 干扰平台签名 SDK。
    Reflect.apply(origOpen, this, arguments);
  };

  XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null): void {
    if (profileXhrSet.has(this) && responseTextDesc?.get && responseDesc?.get) {
      const xhr = this;
      xhr.addEventListener('load', () => {
        if (xhr.status < 200 || xhr.status >= 300) return;
        try {
          const isJsonType = xhr.responseType === 'json';
          const isTextType = xhr.responseType === '' || xhr.responseType === 'text';
          if (!isJsonType && !isTextType) return;
          const payload = isJsonType
            ? responseDesc.get!.call(xhr)
            : JSON.parse(String(responseTextDesc.get!.call(xhr) ?? ''));
          publishDouyinProfile(payload);
        } catch {
          // 忽略解析异常
        }
      }, { once: true });
    }
    const info = targetMap.get(this);
    if (info && responseTextDesc?.get && responseDesc?.get) {
      const xhr = this;
      if (!enabled || blocked.size === 0) {
        // 未启用或黑名单为空时不改写响应属性，仅在加载完成后异步提取只读评论元信息，避免首屏竞态丢失索引。
        xhr.addEventListener('load', () => {
          if (xhr.status < 200 || xhr.status >= 300) return;
          const isJsonType = xhr.responseType === 'json';
          const isTextType = xhr.responseType === '' || xhr.responseType === 'text';
          if (!isJsonType && !isTextType) return;
          try {
            const payload = isJsonType
              ? responseDesc.get!.call(xhr)
              : JSON.parse(String(responseTextDesc.get!.call(xhr) ?? ''));
            const { items } = applyFilter(payload, info);
            publishIndex(items);
          } catch (error) {
            console.warn('【VideoAIGuard】XHR 评论索引提取失败', error);
          }
        }, { once: true });
      } else {
        const cache: FilteredCache = { resolved: false, changed: false };

        const ensureFiltered = (): FilteredCache => {
          if (cache.resolved) return cache;
          if (xhr.readyState !== XMLHttpRequest.DONE || xhr.status < 200 || xhr.status >= 300 || !enabled) {
            return cache;
          }
          cache.resolved = true;
          try {
            const isJsonType = xhr.responseType === 'json';
            const isTextType = xhr.responseType === '' || xhr.responseType === 'text';
            if (!isJsonType && !isTextType) return cache;

            const rawText = isTextType ? String(responseTextDesc.get!.call(xhr) ?? '') : '';
            const payload = isJsonType
              ? structuredCloneSafe(responseDesc.get!.call(xhr))
              : JSON.parse(rawText);
            const { items, changed } = applyFilter(payload, info);
            publishIndex(items);
            if (changed) {
              cache.changed = true;
              cache.json = payload;
              cache.text = JSON.stringify(payload);
            }
          } catch (error) {
            console.warn('【VideoAIGuard】XHR 评论响应处理失败', error);
          }
          return cache;
        };

        Object.defineProperty(xhr, 'responseText', {
          configurable: true,
          get() {
            const result = ensureFiltered();
            if (result.changed && result.text !== undefined) return result.text;
            return responseTextDesc.get!.call(xhr);
          },
        });

        Object.defineProperty(xhr, 'response', {
          configurable: true,
          get() {
            const result = ensureFiltered();
            if (result.changed) {
              return xhr.responseType === 'json' ? result.json : result.text;
            }
            return responseDesc.get!.call(xhr);
          },
        });
      }
    }

    Reflect.apply(origSend, this, arguments);
  };

  // 2. 兼容 window.fetch：非目标请求直接同步原样返回 Promise，零 async 包装开销。
  const origFetch = window.fetch;
  window.fetch = function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const rawUrl = input instanceof Request ? input.url : input instanceof URL ? input.toString() : String(input);
    const info = resolveRequestInfo(method, rawUrl);
    if (!info) {
      if (isDouyinProfileApi(method, rawUrl)) {
        const pendingProfile = origFetch.call(window, input, init);
        void pendingProfile
          .then((res) => (res.ok ? res.clone().json() : null))
          .then((payload) => { if (payload) publishDouyinProfile(payload); })
          .catch(() => {});
        return pendingProfile;
      }
      return origFetch.call(window, input, init);
    }

    const pending = origFetch.call(window, input, init);
    return pending.then(async (response) => {
      if (!response.ok) return response;

      // 未启用或黑名单为空时直接放行原始 Response，异步提取只读评论索引，零延迟不阻塞渲染。
      if (!enabled || blocked.size === 0) {
        void response.clone().json()
          .then((payload) => {
            const { items } = applyFilter(payload, info);
            publishIndex(items);
          })
          .catch(() => {});
        return response;
      }

      try {
        const payload = await response.clone().json();
        if (!enabled) return response;
        const { items, changed } = applyFilter(payload, info);
        publishIndex(items);
        if (!changed) return response;

        const headers = new Headers(response.headers);
        for (const name of ['content-length', 'content-encoding', 'etag', 'content-md5', 'digest']) {
          headers.delete(name);
        }
        return preserveResponseInfo(new Response(JSON.stringify(payload), {
          headers,
          status: response.status,
          statusText: response.statusText,
        }), response);
      } catch (error) {
        console.warn('【VideoAIGuard】Fetch 评论响应处理失败', error);
        return response;
      }
    });
  };
}

/** 深拷贝 JSON 响应对象，避免直接修改浏览器内部冻结对象。 */
function structuredCloneSafe<T>(value: T): T {
  try {
    return structuredClone(value);
  } catch {
    return JSON.parse(JSON.stringify(value)) as T;
  }
}
