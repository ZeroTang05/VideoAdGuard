/**
 * 统一解析插件功能开关。
 * 广告检测、AI 文案检测和 AI 评论屏蔽分别控制各自的处理流程。
 */

export interface FeatureFlags {
  enableAdDetection: boolean;
  enableAiScriptDetection: boolean;
  enableAiCommentBlocking: boolean;
  pluginEnabled: boolean;
}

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

  return {
    enableAdDetection,
    enableAiScriptDetection,
    enableAiCommentBlocking,
    pluginEnabled: enableAdDetection || enableAiScriptDetection || enableAiCommentBlocking,
  };
}

export async function loadFeatureFlags(): Promise<FeatureFlags> {
  const settings = await chrome.storage.local.get([
    'enableExtension',
    'enableAdDetection',
    'enableAiDetection',
    'enableAiScriptDetection',
    'enableAiCommentBlocking',
  ]);
  return resolveFeatureFlags(settings as Record<string, unknown>);
}
