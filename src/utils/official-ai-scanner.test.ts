/** 验证 B 站官方 AI 账号低频巡检器的开关绑定、保守限流、7 天缓存与风控熔断。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OFFICIAL_SCAN_COOLDOWN_MS,
  OFFICIAL_SCAN_INITIAL_DELAY_MS,
  OFFICIAL_SCAN_INTERVAL_MS,
  OFFICIAL_SCAN_MAX_PER_PAGE,
  OfficialAiScanner,
  type OfficialAiCheckOutcome,
  type OfficialScanStoreState,
} from './official-ai-scanner';

describe('OfficialAiScanner 官方 AI 账号低频巡检', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('严格受 AI 评论屏蔽开关控制：未开启时不发起请求，中途关闭时立刻中止并丢弃在途结果', async () => {
    let resolvePending!: (outcome: OfficialAiCheckOutcome) => void;
    const checked: string[] = [];
    const detected: string[] = [];
    const scanner = new OfficialAiScanner({
      checkAccount: (uid) => {
        checked.push(uid);
        return new Promise((resolve) => { resolvePending = resolve; });
      },
      onDetected: (uid) => detected.push(uid),
      isBlocked: () => false,
      loadState: async () => ({ entries: {}, cooldownUntil: 0 }),
      saveState: async () => {},
    });

    // 关闭状态入队不会发任何请求
    scanner.enqueue('10001', 2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(checked).toEqual([]);

    // 开启后入队两个低等级账号，发起第 1 个请求后立即关闭开关
    scanner.setEnabled(true);
    scanner.enqueue('10001', 2);
    scanner.enqueue('10002', 3);
    await vi.advanceTimersByTimeAsync(OFFICIAL_SCAN_INITIAL_DELAY_MS);
    expect(checked).toEqual(['10001']);

    scanner.setEnabled(false);
    resolvePending('ai');
    await vi.advanceTimersByTimeAsync(20_000);
    // 在途结果被丢弃，且第 2 个账号不会被请求
    expect(detected).toEqual([]);
    expect(checked).toEqual(['10001']);
  });

  it('仅巡检 level <= 3，严格遵守单并发 4s 间隔与单页最多 6 个上限', async () => {
    const checkedAt: Array<{ uid: string; at: number }> = [];
    const detected: string[] = [];
    let persisted: OfficialScanStoreState = { entries: {}, cooldownUntil: 0 };

    const scanner = new OfficialAiScanner({
      checkAccount: async (uid) => {
        checkedAt.push({ uid, at: Date.now() });
        return uid === '20003' ? 'ai' : 'normal';
      },
      onDetected: (uid) => detected.push(uid),
      isBlocked: (uid) => uid === '20000',
      loadState: async () => persisted,
      saveState: async (state) => { persisted = state; },
    });
    scanner.setEnabled(true);

    // 高等级与已屏蔽账号不入队
    scanner.enqueue('20000', 2);
    scanner.enqueue('20099', 4);
    scanner.enqueue('20100', 6);
    // 入队 10 个低等级账号，但单页最多查 6 个
    for (let i = 1; i <= 10; i += 1) {
      scanner.enqueue(String(20000 + i), i % 4);
    }

    await vi.advanceTimersByTimeAsync(OFFICIAL_SCAN_INITIAL_DELAY_MS + OFFICIAL_SCAN_INTERVAL_MS * 10);
    expect(checkedAt.map((item) => item.uid)).toEqual([
      '20001', '20002', '20003', '20004', '20005', '20006',
    ]);
    expect(checkedAt.length).toBe(OFFICIAL_SCAN_MAX_PER_PAGE);
    for (let i = 1; i < checkedAt.length; i += 1) {
      expect(checkedAt[i].at - checkedAt[i - 1].at).toBeGreaterThanOrEqual(OFFICIAL_SCAN_INTERVAL_MS);
    }
    expect(detected).toEqual(['20003']);
    expect(persisted.entries['20003']?.status).toBe('ai');
    expect(persisted.entries['20001']?.status).toBe('normal');

    // 切页后再次遇到已缓存的 normal 账号不会重复发请求
    scanner.resetPage();
    scanner.enqueue('20001', 1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(checkedAt.length).toBe(OFFICIAL_SCAN_MAX_PER_PAGE);
  });

  it('命中 rate_limited（-352/-799/412/429）立刻熔断并持久化暂停 30 分钟', async () => {
    const checked: string[] = [];
    let persisted: OfficialScanStoreState = { entries: {}, cooldownUntil: 0 };

    const scanner = new OfficialAiScanner({
      checkAccount: async (uid) => {
        checked.push(uid);
        return 'rate_limited';
      },
      onDetected: () => {},
      isBlocked: () => false,
      loadState: async () => persisted,
      saveState: async (state) => { persisted = state; },
    });
    scanner.setEnabled(true);
    scanner.enqueue('30001', 2);
    scanner.enqueue('30002', 2);

    await vi.advanceTimersByTimeAsync(OFFICIAL_SCAN_INITIAL_DELAY_MS + OFFICIAL_SCAN_INTERVAL_MS * 3);
    expect(checked).toEqual(['30001']);
    expect(persisted.cooldownUntil).toBeGreaterThanOrEqual(Date.now());

    // 即使切换视频页，在 30 分钟冷静期内也不再发起任何请求
    scanner.resetPage();
    scanner.enqueue('30003', 1);
    await vi.advanceTimersByTimeAsync(OFFICIAL_SCAN_COOLDOWN_MS - 10_000);
    expect(checked).toEqual(['30001']);

    // 冷静期结束后恢复巡检
    await vi.advanceTimersByTimeAsync(20_000);
    scanner.enqueue('30004', 1);
    await vi.advanceTimersByTimeAsync(OFFICIAL_SCAN_INTERVAL_MS + 100);
    expect(checked).toEqual(['30001', '30004']);
  });
});
