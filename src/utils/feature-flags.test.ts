/** 覆盖功能开关、分平台评论开关、共享池开关与封面角标独立开关的默认值和联动解析。 */
import { describe, expect, it } from 'vitest';
import { isCommentBlockingEnabledForPlatform, resolveFeatureFlags } from './feature-flags';

describe('resolveFeatureFlags', () => {
  it('未设置时默认全部开启', () => {
    expect(resolveFeatureFlags({})).toEqual({
      enableAdDetection: true,
      enableAiScriptDetection: true,
      enableAiCommentBlocking: true,
      enableBilibiliCommentBlocking: true,
      enableDouyinCommentBlocking: true,
      enableXiaohongshuCommentBlocking: true,
      enableSharedBlocklist: true,
      enableSharedBlocklistUpload: true,
      enableBilibiliOfficialAiScan: true,
      showAdCardLabel: true,
      showAiCardLabel: true,
      pluginEnabled: true,
    });
  });

  it('可单独关闭封面角标、分平台开关、共享屏蔽池与官方 AI 巡检', () => {
    const flags = resolveFeatureFlags({
      enableAdDetection: true,
      enableAiScriptDetection: true,
      enableAiCommentBlocking: true,
      enableBilibiliCommentBlocking: true,
      enableDouyinCommentBlocking: false,
      enableXiaohongshuCommentBlocking: false,
      enableSharedBlocklist: false,
      enableSharedBlocklistUpload: false,
      enableBilibiliOfficialAiScan: false,
      showAdCardLabel: false,
      showAiCardLabel: false,
    });

    expect(flags.showAdCardLabel).toBe(false);
    expect(flags.showAiCardLabel).toBe(false);
    expect(flags.enableSharedBlocklist).toBe(false);
    expect(flags.enableSharedBlocklistUpload).toBe(false);
    expect(flags.enableBilibiliOfficialAiScan).toBe(false);
    expect(isCommentBlockingEnabledForPlatform(flags, 'bilibili')).toBe(true);
    expect(isCommentBlockingEnabledForPlatform(flags, 'douyin')).toBe(false);
    expect(isCommentBlockingEnabledForPlatform(flags, 'xiaohongshu')).toBe(false);
  });

  it('评论屏蔽总开关关闭时三平台均关闭', () => {
    const flags = resolveFeatureFlags({
      enableAiCommentBlocking: false,
      enableBilibiliCommentBlocking: true,
      enableDouyinCommentBlocking: true,
      enableXiaohongshuCommentBlocking: true,
    });

    expect(isCommentBlockingEnabledForPlatform(flags, 'bilibili')).toBe(false);
    expect(isCommentBlockingEnabledForPlatform(flags, 'douyin')).toBe(false);
    expect(isCommentBlockingEnabledForPlatform(flags, 'xiaohongshu')).toBe(false);
  });
});
