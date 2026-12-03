/** 验证评估指标的计算口径，避免未标注样本和失败记录影响准确率。 */
import { describe, expect, it } from 'vitest';
import { parseReview, readSamples, summarize } from '../scripts/evaluate-ai-comments.mjs';

describe('AI 评论批量评估指标', () => {
  it('只统计已成功完成且人工标注为 ai 或 human 的结果', () => {
    const summary = summarize([
      { status: 'ok', label: 'ai', review: { shared: true } },
      { status: 'ok', label: 'ai', review: { shared: true } },
      { status: 'ok', label: 'ai', review: { shared: false } },
      { status: 'ok', label: 'human', review: { shared: true } },
      { status: 'ok', label: 'human', review: { shared: false } },
      { status: 'ok', label: 'human', review: { shared: false } },
      { status: 'ok', label: 'human', review: { shared: false } },
      { status: 'ok', label: '', review: { shared: true } },
      { status: 'ok', label: 'uncertain', review: { shared: true } },
      { status: 'error', label: 'ai' },
    ]);
    expect(summary).toMatchObject({ completed: 9, failed: 1, shared: 5, labeled: 7 });
    expect(summary.confusionMatrix).toEqual({ truePositive: 2, falsePositive: 1, falseNegative: 1, trueNegative: 3 });
    expect(summary.metrics.accuracy).toBeCloseTo(5 / 7);
    expect(summary.metrics.precision).toBeCloseTo(2 / 3);
    expect(summary.metrics.recall).toBeCloseTo(2 / 3);
    expect(summary.metrics.falsePositiveRate).toBeCloseTo(1 / 4);
    expect(summary.metrics.falseNegativeRate).toBeCloseTo(1 / 3);
  });

  it('没有人工标签时不生成准确率数值', () => {
    const summary = summarize([{ status: 'ok', label: '', review: { shared: false } }]);
    expect(summary.labeled).toBe(0);
    expect(Object.values(summary.metrics)).toEqual([null, null, null, null, null]);
  });

  it('区分零检出率和缺少分母的指标', () => {
    const summary = summarize([{ status: 'ok', label: 'ai', review: { shared: false } }]);
    expect(summary.metrics).toEqual({ accuracy: 0, precision: null, recall: 0, falsePositiveRate: null, falseNegativeRate: 1 });
  });

  it('输入只有表头时明确要求填写真实评论', () => {
    expect(() => readSamples('id,nickname,level,comment,label\n')).toThrow('输入文件没有评论');
  });

  it('正确解析可选的 level 列并校验等级范围', () => {
    const samples = readSamples([
      'id,nickname,level,comment,label',
      '1,某条鱼,2,这是一条测试评论内容,ai',
      '2,老用户,LV5,另一条测试评论内容,human',
      '3,未知用户,,缺少等级的评论内容,',
    ].join('\n'));
    expect(samples.map(sample => sample.level)).toEqual([2, 5, null]);
    expect(readSamples('nickname,comment\n旧格式,不带等级列的评论')[0].level).toBeNull();
    expect(() => readSamples('id,nickname,level,comment\n1,坏数据,7,越界等级')).toThrow('level 只能为 0~6');
    expect(() => readSamples('id,nickname,level,comment\n1,坏数据,abc,非法等级')).toThrow('level 只能为 0~6');
  });

  it('只校验模型返回的 verdict 字段', () => {
    expect(parseReview('{"verdict":"strongly_suspected"}')).toEqual({ verdict: 'strongly_suspected', shared: true });
    expect(parseReview('{"verdict":"uncertain"}')).toEqual({ verdict: 'uncertain', shared: false });
    expect(() => parseReview('{"verdict":"ai"}')).toThrow('verdict');
  });
});
