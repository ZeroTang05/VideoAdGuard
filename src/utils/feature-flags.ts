/**
 * 统一解析插件功能开关。
 * 广告检测、AI 文案检测和 AI 评论屏蔽分别控制各自的处理流程。
 */

export type CommentBlockingPlatform = 'bilibili' | 'douyin' | 'xiaohongshu';

export interface FeatureFlags {
  enableAdDetection: boolean;
  enableAiScriptDetection: boolean;
  enableAiCommentBlocking: boolean;
  enableBilibiliCommentBlocking: boolean;
  enableDouyinCommentBlocking: boolean;
  enableXiaohongshuCommentBlocking: boolean;
  enableSharedBlocklist: boolean;
  /** 是否允许向共享后端与第三方复核模型（MiniMax）上传主动标记的评论/主页文本。 */
  enableSharedBlocklistUpload: boolean;
  enableBilibiliOfficialAiScan: boolean;
  showAdCardLabel: boolean;
  showAiCardLabel: boolean;
  pluginEnabled: boolean;
}

export const FEATURE_FLAG_STORAGE_KEYS = [
  'enableExtension',
  'enableAdDetection',
  'enableAiDetection',
  'enableAiScriptDetection',
  'enableAiCommentBlocking',
  'enableBilibiliCommentBlocking',
  'enableDouyinCommentBlocking',
  'enableXiaohongshuCommentBlocking',
  'enableSharedBlocklist',
  'enableSharedBlocklistUpload',
  'enableBilibiliOfficialAiScan',
  'showAdCardLabel',
  'showAiCardLabel',
] as const;

export function resolveFeatureFlags(settings: Record<string, unknown>): FeatureFlags {
  const legacyEnabled = settings.enableExtension !== false;
  const enableAdDetection = typeof settings.enableAdDetection === 'boolean'
    ? settings.enableAdDetection
    : legacyEnabled;
  const legacyAiEnabled = typeof settings.enableAiDetection === 'boolean'
    ? settings.enableAiDetection
    : legacyEnabled;
  const enableAiScriptDetection = typeof settings.enableAiScriptDetection === 'boolean'
    ? settings.enableAiScriptDetection : legacyAiEnabled;
  const enableAiCommentBlocking = typeof settings.enableAiCommentBlocking === 'boolean'
    ? settings.enableAiCommentBlocking : legacyAiEnabled;
  const enableBilibiliCommentBlocking = settings.enableBilibiliCommentBlocking !== false;
  const enableDouyinCommentBlocking = settings.enableDouyinCommentBlocking !== false;
  const enableXiaohongshuCommentBlocking = settings.enableXiaohongshuCommentBlocking !== false;
  const enableSharedBlocklist = settings.enableSharedBlocklist !== false;
  const enableSharedBlocklistUpload = settings.enableSharedBlocklistUpload !== false;
  const enableBilibiliOfficialAiScan = settings.enableBilibiliOfficialAiScan !== false;
  const showAdCardLabel = settings.showAdCardLabel !== false;
  const showAiCardLabel = settings.showAiCardLabel !== false;

  return {
    enableAdDetection,
    enableAiScriptDetection,
    enableAiCommentBlocking,
    enableBilibiliCommentBlocking,
    enableDouyinCommentBlocking,
    enableXiaohongshuCommentBlocking,
    enableSharedBlocklist,
    enableSharedBlocklistUpload,
    enableBilibiliOfficialAiScan,
    showAdCardLabel,
    showAiCardLabel,
    pluginEnabled: enableAdDetection || enableAiScriptDetection || enableAiCommentBlocking,
  };
}

/** 判断指定平台的评论与主页屏蔽是否处于开启状态。 */
export function isCommentBlockingEnabledForPlatform(
  flags: FeatureFlags,
  platform: CommentBlockingPlatform,
): boolean {
  if (!flags.enableAiCommentBlocking) return false;
  if (platform === 'bilibili') return flags.enableBilibiliCommentBlocking;
  if (platform === 'douyin') return flags.enableDouyinCommentBlocking;
  return flags.enableXiaohongshuCommentBlocking;
}

export async function loadFeatureFlags(): Promise<FeatureFlags> {
  const settings = await chrome.storage.local.get([...FEATURE_FLAG_STORAGE_KEYS]);
  return resolveFeatureFlags(settings as Record<string, unknown>);
}
