/** 验证 B 站 Vue SSR 水合守卫对 readyState、data-server-rendered 与 #biliMainHeader 的判定边界。 */
import { describe, expect, it } from 'vitest';
import { isBilibiliPageHydrated, type HydrationDocumentLike } from './page-hydration';

function fakeDoc(options: {
  readyState?: string;
  hasServerRendered?: boolean;
  headerChildren?: number | null;
}): HydrationDocumentLike {
  return {
    readyState: options.readyState ?? 'complete',
    querySelector: (selector: string) =>
      selector === '[data-server-rendered]' && options.hasServerRendered ? {} : null,
    getElementById: (id: string) =>
      id === 'biliMainHeader' && options.headerChildren !== null && options.headerChildren !== undefined
        ? { childElementCount: options.headerChildren }
        : null,
  };
}

describe('B 站页面 SSR 水合完成判定', () => {
  it('文档未完成 load 时不允许注入 DOM', () => {
    expect(isBilibiliPageHydrated(fakeDoc({ readyState: 'loading', hasServerRendered: false, headerChildren: 2 }))).toBe(false);
    expect(isBilibiliPageHydrated(fakeDoc({ readyState: 'interactive', hasServerRendered: false, headerChildren: 2 }))).toBe(false);
  });

  it('仍存在 data-server-rendered 标记时不允许注入 DOM', () => {
    expect(isBilibiliPageHydrated(fakeDoc({ readyState: 'complete', hasServerRendered: true, headerChildren: 2 }))).toBe(false);
  });

  it('#biliMainHeader 存在但尚未渲染子节点时继续等待', () => {
    expect(isBilibiliPageHydrated(fakeDoc({ readyState: 'complete', hasServerRendered: false, headerChildren: 0 }))).toBe(false);
  });

  it('load 完成、无 SSR 标记且顶栏已渲染（或页面无顶栏容器）时判定水合完成', () => {
    expect(isBilibiliPageHydrated(fakeDoc({ readyState: 'complete', hasServerRendered: false, headerChildren: 1 }))).toBe(true);
    expect(isBilibiliPageHydrated(fakeDoc({ readyState: 'complete', hasServerRendered: false, headerChildren: null }))).toBe(true);
  });
});
