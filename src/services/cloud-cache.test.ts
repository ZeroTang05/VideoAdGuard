/** 验证多源共享缓存的主备顺序回退读取、批量补全与全量并行上传逻辑。 */
import { describe, expect, it } from 'vitest';
import {
  clearUnsupportedRoutes,
  fanOutOrigins,
  fetchBatchWithFallback,
  isRouteUnsupported,
  markRouteUnsupported,
  mergeBatchFallback,
  normalizeRouteKey,
  queryOrderedOrigins,
  type RemoteBatchItem,
} from './cloud-cache';

const PRIMARY = 'https://primary.example.com';
const BACKUP1 = 'https://backup1.example.com';
const BACKUP2 = 'https://backup2.example.com';

const adItem = {
  bvid: 'BV1xx411c7mD',
  exist: true,
  goodName: ['商品甲'],
  adTimeRanges: [[10, 30]] as [number, number][],
  model: 'MiniMax-M3.1-Flash',
  provider: 'anthropic',
  detectedAt: 1700000000000,
  isDetectionConfident: true,
  accuracy: 'accurate' as const,
  source: 'ai' as const,
  version: 1,
};

const scriptItem = {
  bvid: 'BV1xx411c7mD',
  aiScore: 85,
  model: 'MiniMax-M3.1-Flash',
  provider: 'anthropic',
  detectedAt: 1700000000000,
  criteriaVersion: 1,
  version: 1,
};

describe('多源后端主备回退与全量上传', () => {
  it('主用命中时直接返回，不再访问备用节点', async () => {
    const visited: string[] = [];
    const hit = await queryOrderedOrigins([PRIMARY, BACKUP1, BACKUP2], async (origin) => {
      visited.push(origin);
      return origin === PRIMARY ? 'from-primary' : 'from-backup';
    });
    expect(hit).toBe('from-primary');
    expect(visited).toEqual([PRIMARY]);
  });

  it('主用未命中或失败时按顺序回退到备用节点', async () => {
    const visited: string[] = [];
    const hit = await queryOrderedOrigins([PRIMARY, BACKUP1, BACKUP2], async (origin) => {
      visited.push(origin);
      return origin === BACKUP2 ? 'from-backup2' : null;
    });
    expect(hit).toBe('from-backup2');
    expect(visited).toEqual([PRIMARY, BACKUP1, BACKUP2]);
  });

  it('批量查询优先保留主用数据，仅把缺失视频回退给备用节点补全', async () => {
    const calls: Array<{ origin: string; bvids: string[] }> = [];
    const result = await fetchBatchWithFallback(
      [PRIMARY, BACKUP1],
      ['BV1xx411c7mD', 'BV1GJ411x7h7'],
      async (origin, batch): Promise<Record<string, RemoteBatchItem>> => {
        calls.push({ origin, bvids: batch });
        if (origin === PRIMARY) {
          return {
            BV1xx411c7mD: { ad: adItem, aiScript: scriptItem, aiScriptLabel: true },
            BV1GJ411x7h7: { ad: null, aiScript: null },
          };
        }
        return {
          BV1GJ411x7h7: { ad: { ...adItem, bvid: 'BV1GJ411x7h7' }, aiScript: null, aiScriptLabel: false },
        };
      },
    );

    expect(calls).toEqual([
      { origin: PRIMARY, bvids: ['BV1xx411c7mD', 'BV1GJ411x7h7'] },
      { origin: BACKUP1, bvids: ['BV1GJ411x7h7'] },
    ]);
    expect(result?.BV1xx411c7mD.aiScriptLabel).toBe(true);
    expect(result?.BV1GJ411x7h7.ad?.bvid).toBe('BV1GJ411x7h7');
    expect(result?.BV1GJ411x7h7.aiScriptLabel).toBe(false);
  });

  it('主用已覆盖全部批量条目时不触发备用查询', async () => {
    const calls: string[] = [];
    const result = await fetchBatchWithFallback([PRIMARY, BACKUP1], ['BV1xx411c7mD'], async (origin) => {
      calls.push(origin);
      return { BV1xx411c7mD: { ad: adItem, aiScript: scriptItem } };
    });
    expect(calls).toEqual([PRIMARY]);
    expect(result?.BV1xx411c7mD.ad).toEqual(adItem);
  });

  it('主用节点已有的人工标注不会被备用节点覆盖', () => {
    const primary: Record<string, RemoteBatchItem> = {
      BV1xx411c7mD: { ad: null, aiScript: null, aiScriptLabel: false },
    };
    const backup: Record<string, RemoteBatchItem> = {
      BV1xx411c7mD: { ad: adItem, aiScript: scriptItem, aiScriptLabel: true },
    };
    const merged = mergeBatchFallback(primary, backup);
    expect(merged.BV1xx411c7mD.ad).toEqual(adItem);
    expect(merged.BV1xx411c7mD.aiScript).toEqual(scriptItem);
    expect(merged.BV1xx411c7mD.aiScriptLabel).toBe(false);
  });

  it('上传默认并行扇出至全部已配置节点', async () => {
    const targets: string[] = [];
    const results = await fanOutOrigins([PRIMARY, BACKUP1, BACKUP2], async (origin) => {
      targets.push(origin);
      return origin !== BACKUP1;
    });
    expect(targets).toEqual([PRIMARY, BACKUP1, BACKUP2]);
    expect(results).toEqual([true, false, true]);
  });

  it('按节点与路由键缓存 404 不支持接口，避免重复调用与告警', () => {
    clearUnsupportedRoutes();
    expect(normalizeRouteKey('/api/cache/BV1xx411c7mD?parts=1')).toBe('/api/cache/:bvid');
    expect(normalizeRouteKey('/api/ai-script/BV1xx411c7mD?parts=1')).toBe('/api/ai-script/:bvid');
    expect(normalizeRouteKey('/api/ai-comment-blocklist/douyin')).toBe('/api/ai-comment-blocklist/douyin');

    const t0 = 1_700_000_000_000;
    expect(isRouteUnsupported(BACKUP1, '/api/ai-comment-blocklist/douyin', t0)).toBe(false);
    markRouteUnsupported(BACKUP1, '/api/ai-comment-blocklist/douyin', t0);
    expect(isRouteUnsupported(BACKUP1, '/api/ai-comment-blocklist/douyin', t0 + 1000)).toBe(true);
    expect(isRouteUnsupported(PRIMARY, '/api/ai-comment-blocklist/douyin', t0 + 1000)).toBe(false);
    // 过期后自动恢复允许探测
    expect(isRouteUnsupported(BACKUP1, '/api/ai-comment-blocklist/douyin', t0 + 31 * 60 * 1000)).toBe(false);
  });
});
