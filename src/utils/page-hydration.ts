/**
 * B 站页面 Vue SSR 水合守卫：
 * 在页面尚未完成 load、仍存在 Vue 2 SSR 标记（data-server-rendered）或顶栏容器
 * #biliMainHeader 尚未挂载内容前，推迟一切向原版页面 DOM 插入节点的操作，
 * 避免破坏 Vue 2 SSR 水合引发 #app 重建及 #biliMainHeader 二次挂载崩溃。
 */

const DEFAULT_FALLBACK_MS = 3000;

export interface HydrationDocumentLike {
  readyState: string;
  querySelector(selector: string): unknown;
  getElementById(id: string): { childElementCount: number } | null;
}

/** 判断页面是否已满足水合完成条件（纯判断函数，便于单元测试）。 */
export function isBilibiliPageHydrated(doc: HydrationDocumentLike = document): boolean {
  if (doc.readyState !== 'complete') return false;
  if (doc.querySelector('[data-server-rendered]') !== null) return false;
  const header = doc.getElementById('biliMainHeader');
  if (header && header.childElementCount === 0) return false;
  return true;
}

let hydrated = false;
let pendingPromise: Promise<void> | null = null;

/** 同步检查当前页面是否已通过水合守卫。 */
export function isPageHydrated(): boolean {
  return hydrated;
}

/**
 * 等待页面完成初始 Vue SSR 水合与顶栏挂载后再允许注入 DOM。
 * 首次解析后结果永久缓存，后续 SPA 切视频/切分 P 不产生额外延迟。
 */
export function whenPageHydrated(fallbackMs = DEFAULT_FALLBACK_MS): Promise<void> {
  if (hydrated) return Promise.resolve();
  if (pendingPromise) return pendingPromise;

  pendingPromise = new Promise<void>((resolve) => {
    let observer: MutationObserver | null = null;
    let fallbackTimer: number | null = null;
    let settled = false;

    const finish = (deferTick: boolean) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('load', onLoad);
      observer?.disconnect();
      observer = null;
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      const complete = () => {
        hydrated = true;
        resolve();
      };
      // 让出一次宏任务，确保 Vue 2 patch 后的同步 mounted 与 $nextTick 全部执行完毕。
      if (deferTick) window.setTimeout(complete, 0);
      else complete();
    };

    const check = () => {
      if (isBilibiliPageHydrated(document)) {
        finish(true);
      }
    };

    const startObserving = () => {
      if (settled) return;
      check();
      if (settled) return;

      const root = document.documentElement;
      if (root) {
        observer = new MutationObserver(check);
        observer.observe(root, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['data-server-rendered'],
        });
      }
      // 兜底定时器：防止非标准页面或第三方美化插件清空 #biliMainHeader 时永久阻塞挂载。
      fallbackTimer = window.setTimeout(() => finish(false), fallbackMs);
    };

    const onLoad = () => {
      startObserving();
    };

    if (document.readyState === 'complete') {
      startObserving();
    } else {
      window.addEventListener('load', onLoad, { once: true });
    }
  });

  return pendingPromise;
}
