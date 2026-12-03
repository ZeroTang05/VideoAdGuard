/** 检查首页批量结果的合并规则，避免当前库部分命中时遗漏历史标签。 */
import { describe, expect, it } from 'vitest';
import { mergeBatchResults, type RemoteBatchItem } from './cloud-cache';

const first = 'BV1xx411c7mD';
const second = 'BV1GJ411x7h7';
const empty: RemoteBatchItem = { ad: null, aiScript: null };

describe('当前库与历史库的标签合并', () => {
  it('同一视频保留真实广告记录，并补齐历史文案标注', async () => {
    const response = await fetch(`https://videoadguard-api.0100320.xyz/api/cache/${first}`, {
      signal: AbortSignal.timeout(5_000),
    });
    expect(response.ok).toBe(true);
    const payload = await response.json();
    expect(payload.success).toBe(true);
    expect(payload.data.bvid).toBe(first);
    const ad = payload.data;
    const combined = mergeBatchResults(
      { [first]: { ad, aiScript: null } },
      { [first]: { ...empty, aiScriptLabel: true } },
    );
    expect(combined[first].ad).toBe(ad);
    expect(combined[first].aiScriptLabel).toBe(true);
  }, 10_000);

  it('同一批视频同时保留当前库和历史库中的人工标签', () => {
    const combined = mergeBatchResults(
      { [first]: { ...empty, aiScriptLabel: false }, [second]: empty },
      { [second]: { ...empty, aiScriptLabel: true } },
    );
    expect(combined[first].aiScriptLabel).toBe(false);
    expect(combined[second].aiScriptLabel).toBe(true);
  });

  it('当前的否定标注覆盖历史的肯定标注', () => {
    const combined = mergeBatchResults(
      { [first]: { ...empty, aiScriptLabel: false } },
      { [first]: { ...empty, aiScriptLabel: true } },
    );
    expect(combined[first].aiScriptLabel).toBe(false);
  });

  it('当前库不可用时可以使用历史库的完整结果', () => {
    const history = { [first]: { ...empty, aiScriptLabel: true }, [second]: empty };
    expect(mergeBatchResults({}, history)).toEqual(history);
  });

  it('历史库不可用时保留当前结果，空记录仍可被标记为查询完成', () => {
    const current = { [first]: { ...empty, aiScriptLabel: false }, [second]: empty };
    expect(mergeBatchResults(current, {})).toEqual(current);
  });

  it('合并后不改动两个来源的原始结果', () => {
    const current = { [first]: empty };
    const history = { [first]: { ...empty, aiScriptLabel: true } };
    const before = structuredClone({ current, history });
    mergeBatchResults(current, history);
    expect({ current, history }).toEqual(before);
  });
});
