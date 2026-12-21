/**
 * B 站官方 AI 账号标识（sys_notice.id === 78）前端极低频巡检器。
 *
 * 防风控策略（保护用户账号与 IP）：
 * - 严格受 AI 评论屏蔽总开关（enableAiCommentBlocking）控制，关闭即停、丢弃在途结果。
 * - 仅巡检 level <= 3 且不在本机/共享屏蔽名单、且未命中 7 天本地缓存的 UID。
 * - 严格单并发串行，首次请求延迟 2 秒，相邻两次请求间隔 >= 4 秒，每个视频页最多查询 6 个新 UID。
 * - 遇 -352 / -799 / 412 / 429 立即熔断并持久化暂停 30 分钟，不重试。
 */

export type OfficialAiCheckOutcome = 'ai' | 'normal' | 'rate_limited' | 'error';

export interface OfficialScanCacheEntry {
  /** 'ai' 表示命中官方 AI 标记，'normal' 表示未命中。 */
  status: 'ai' | 'normal';
  /** 查询时间戳（毫秒）。 */
  checkedAt: number;
}

export interface OfficialScanStoreState {
  entries: Record<string, OfficialScanCacheEntry>;
  cooldownUntil: number;
}

export interface OfficialAiScannerOptions {
  checkAccount: (uid: string) => Promise<OfficialAiCheckOutcome>;
  onDetected: (uid: string) => void;
  isBlocked: (uid: string) => boolean;
  isPageVisible?: () => boolean;
  loadState: () => Promise<OfficialScanStoreState>;
  saveState: (state: OfficialScanStoreState) => Promise<void>;
  now?: () => number;
  maxLevel?: number;
  initialDelayMs?: number;
  intervalMs?: number;
  maxPerPage?: number;
  cacheTtlMs?: number;
  maxCacheEntries?: number;
  cooldownMs?: number;
  maxConsecutiveErrors?: number;
}

export const OFFICIAL_SCAN_STORAGE_KEY = 'aiCommentOfficialScanState';
export const OFFICIAL_SCAN_MAX_LEVEL = 3;
export const OFFICIAL_SCAN_INITIAL_DELAY_MS = 2_000;
export const OFFICIAL_SCAN_INTERVAL_MS = 4_000;
export const OFFICIAL_SCAN_MAX_PER_PAGE = 6;
export const OFFICIAL_SCAN_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const OFFICIAL_SCAN_MAX_CACHE_ENTRIES = 2_000;
export const OFFICIAL_SCAN_COOLDOWN_MS = 30 * 60 * 1000;
export const OFFICIAL_SCAN_MAX_CONSECUTIVE_ERRORS = 2;

export function parseOfficialScanState(raw: unknown, nowMs: number, ttlMs = OFFICIAL_SCAN_CACHE_TTL_MS): OfficialScanStoreState {
  const entries: Record<string, OfficialScanCacheEntry> = {};
  let cooldownUntil = 0;
  if (!raw || typeof raw !== 'object') return { entries, cooldownUntil };
  const record = raw as { entries?: unknown; cooldownUntil?: unknown };
  if (typeof record.cooldownUntil === 'number' && Number.isFinite(record.cooldownUntil) && record.cooldownUntil > nowMs) {
    cooldownUntil = record.cooldownUntil;
  }
  if (record.entries && typeof record.entries === 'object') {
    for (const [uid, item] of Object.entries(record.entries as Record<string, unknown>)) {
      if (!/^[1-9]\d{0,19}$/.test(uid) || !item || typeof item !== 'object') continue;
      const candidate = item as { status?: unknown; checkedAt?: unknown };
      if ((candidate.status === 'ai' || candidate.status === 'normal')
        && typeof candidate.checkedAt === 'number'
        && Number.isFinite(candidate.checkedAt)
        && nowMs - candidate.checkedAt < ttlMs) {
        entries[uid] = { status: candidate.status, checkedAt: candidate.checkedAt };
      }
    }
  }
  return { entries, cooldownUntil };
}

function pruneEntries(
  entries: Record<string, OfficialScanCacheEntry>,
  nowMs: number,
  ttlMs: number,
  maxEntries: number,
): Record<string, OfficialScanCacheEntry> {
  const fresh = Object.entries(entries)
    .filter(([, value]) => nowMs - value.checkedAt < ttlMs)
    .sort((a, b) => b[1].checkedAt - a[1].checkedAt)
    .slice(0, maxEntries);
  return Object.fromEntries(fresh);
}

export class OfficialAiScanner {
  private readonly maxLevel: number;
  private readonly initialDelayMs: number;
  private readonly intervalMs: number;
  private readonly maxPerPage: number;
  private readonly cacheTtlMs: number;
  private readonly maxCacheEntries: number;
  private readonly cooldownMs: number;
  private readonly maxConsecutiveErrors: number;
  private readonly now: () => number;
  private readonly isPageVisible: () => boolean;

  private enabled = false;
  private stateLoaded = false;
  private loadingPromise: Promise<void> | null = null;
  private cache: Record<string, OfficialScanCacheEntry> = {};
  private cooldownUntil = 0;
  private queue: string[] = [];
  private queuedSet = new Set<string>();
  private pageScanned = 0;
  private consecutiveErrors = 0;
  private lastRequestAt = 0;
  private inFlight = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;

  constructor(private readonly options: OfficialAiScannerOptions) {
    this.maxLevel = options.maxLevel ?? OFFICIAL_SCAN_MAX_LEVEL;
    this.initialDelayMs = options.initialDelayMs ?? OFFICIAL_SCAN_INITIAL_DELAY_MS;
    this.intervalMs = options.intervalMs ?? OFFICIAL_SCAN_INTERVAL_MS;
    this.maxPerPage = options.maxPerPage ?? OFFICIAL_SCAN_MAX_PER_PAGE;
    this.cacheTtlMs = options.cacheTtlMs ?? OFFICIAL_SCAN_CACHE_TTL_MS;
    this.maxCacheEntries = options.maxCacheEntries ?? OFFICIAL_SCAN_MAX_CACHE_ENTRIES;
    this.cooldownMs = options.cooldownMs ?? OFFICIAL_SCAN_COOLDOWN_MS;
    this.maxConsecutiveErrors = options.maxConsecutiveErrors ?? OFFICIAL_SCAN_MAX_CONSECUTIVE_ERRORS;
    this.now = options.now ?? (() => Date.now());
    this.isPageVisible = options.isPageVisible ?? (() => typeof document === 'undefined' || !document.hidden);
  }

  /** 绑定 AI 评论屏蔽总开关：关闭时立刻停止一切待执行任务并丢弃在途结果。 */
  setEnabled(nextEnabled: boolean): void {
    if (this.enabled === nextEnabled) return;
    this.enabled = nextEnabled;
    if (!nextEnabled) {
      this.generation += 1;
      this.clearTimer();
      this.queue = [];
      this.queuedSet.clear();
      this.pageScanned = 0;
      this.consecutiveErrors = 0;
      return;
    }
    this.scheduleNext();
  }

  /** 切换视频页面时清空旧页队列并重置单页配额，同时保留 7 天缓存与全局熔断冷静期。 */
  resetPage(): void {
    this.generation += 1;
    this.clearTimer();
    this.queue = [];
    this.queuedSet.clear();
    this.pageScanned = 0;
    this.consecutiveErrors = 0;
  }

  /** 页面前后台切换时暂停或恢复调度。 */
  handleVisibilityChange(): void {
    if (!this.enabled) return;
    if (!this.isPageVisible()) {
      this.clearTimer();
      return;
    }
    this.scheduleNext();
  }

  /** 将符合等级条件的候选账号加入低频巡检队列。 */
  enqueue(uid: string, level: number | undefined): void {
    if (!this.enabled) return;
    if (typeof level !== 'number' || !Number.isSafeInteger(level) || level < 0 || level > this.maxLevel) return;
    if (!/^[1-9]\d{0,19}$/.test(uid)) return;
    if (this.options.isBlocked(uid) || this.queuedSet.has(uid)) return;
    if (this.pageScanned >= this.maxPerPage || this.consecutiveErrors >= this.maxConsecutiveErrors) return;
    if (this.now() < this.cooldownUntil) return;

    const cached = this.cache[uid];
    if (cached && this.now() - cached.checkedAt < this.cacheTtlMs) {
      if (cached.status === 'ai') this.options.onDetected(uid);
      return;
    }

    // 队列上限保持与单页配额同量级，避免无意义堆积。
    if (this.queue.length >= this.maxPerPage * 2) return;
    this.queuedSet.add(uid);
    this.queue.push(uid);
    this.scheduleNext();
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private async ensureStateLoaded(): Promise<void> {
    if (this.stateLoaded) return;
    if (!this.loadingPromise) {
      this.loadingPromise = this.options.loadState()
        .then((loaded) => {
          const nowMs = this.now();
          const parsed = parseOfficialScanState(loaded, nowMs, this.cacheTtlMs);
          this.cache = { ...parsed.entries, ...this.cache };
          this.cooldownUntil = Math.max(this.cooldownUntil, parsed.cooldownUntil);
          this.stateLoaded = true;
        })
        .catch(() => {
          this.stateLoaded = true;
        })
        .finally(() => {
          this.loadingPromise = null;
        });
    }
    await this.loadingPromise;
  }

  private scheduleNext(): void {
    if (!this.enabled || !this.isPageVisible() || this.inFlight || this.timer !== null) return;
    if (this.queue.length === 0 || this.pageScanned >= this.maxPerPage) return;
    if (this.consecutiveErrors >= this.maxConsecutiveErrors) return;
    if (this.now() < this.cooldownUntil) return;

    const nowMs = this.now();
    const waitMs = this.lastRequestAt === 0
      ? this.initialDelayMs
      : Math.max(0, this.lastRequestAt + this.intervalMs - nowMs);
    const generation = this.generation;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (generation !== this.generation) return;
      void this.processNext(generation);
    }, waitMs);
  }

  private async processNext(generation: number): Promise<void> {
    if (!this.enabled || !this.isPageVisible() || this.inFlight || generation !== this.generation) return;
    await this.ensureStateLoaded();
    if (!this.enabled || !this.isPageVisible() || generation !== this.generation) return;
    if (this.now() < this.cooldownUntil) {
      this.queue = [];
      this.queuedSet.clear();
      return;
    }

    let uid: string | undefined;
    while (this.queue.length > 0) {
      const candidate = this.queue.shift()!;
      this.queuedSet.delete(candidate);
      if (this.options.isBlocked(candidate)) continue;
      const cached = this.cache[candidate];
      if (cached && this.now() - cached.checkedAt < this.cacheTtlMs) {
        if (cached.status === 'ai' && this.enabled) this.options.onDetected(candidate);
        continue;
      }
      uid = candidate;
      break;
    }
    if (!uid || this.pageScanned >= this.maxPerPage) return;

    this.inFlight = true;
    this.lastRequestAt = this.now();
    this.pageScanned += 1;
    let outcome: OfficialAiCheckOutcome = 'error';
    try {
      outcome = await this.options.checkAccount(uid);
    } catch {
      outcome = 'error';
    } finally {
      this.inFlight = false;
    }

    if (!this.enabled || generation !== this.generation) return;

    const finishedAt = this.now();
    if (outcome === 'rate_limited') {
      this.cooldownUntil = finishedAt + this.cooldownMs;
      this.queue = [];
      this.queuedSet.clear();
      await this.persistState(finishedAt);
      return;
    }

    if (outcome === 'error') {
      this.consecutiveErrors += 1;
      if (this.consecutiveErrors >= this.maxConsecutiveErrors) {
        this.queue = [];
        this.queuedSet.clear();
        return;
      }
      this.scheduleNext();
      return;
    }

    this.consecutiveErrors = 0;
    this.cache[uid] = { status: outcome, checkedAt: finishedAt };
    await this.persistState(finishedAt);

    if (outcome === 'ai' && this.enabled && generation === this.generation && !this.options.isBlocked(uid)) {
      this.options.onDetected(uid);
    }
    this.scheduleNext();
  }

  private async persistState(nowMs: number): Promise<void> {
    this.cache = pruneEntries(this.cache, nowMs, this.cacheTtlMs, this.maxCacheEntries);
    try {
      await this.options.saveState({
        entries: this.cache,
        cooldownUntil: this.cooldownUntil,
      });
    } catch {
      // 存储写入失败不影响主流程
    }
  }
}
