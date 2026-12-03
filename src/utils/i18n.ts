/** 扩展多语言读取与弹窗 DOM 文本应用工具。 */

/** 读取扩展语言包文本，非扩展环境或缺失键时回退到传入默认值。 */
export function t(key: string, fallback = ''): string {
  const value = typeof chrome !== 'undefined' ? chrome.i18n?.getMessage?.(key) : '';
  return value || fallback;
}

/** 判断当前浏览器界面是否为中文环境。 */
export function isChineseUi(): boolean {
  const lang = (typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage?.())
    || (typeof navigator !== 'undefined' ? navigator.language : 'zh-CN');
  return lang.toLowerCase().startsWith('zh');
}

/** 按 data-i18n / data-i18n-placeholder / data-i18n-title 属性批量本地化弹窗节点。 */
export function applyI18n(root: ParentNode = document): void {
  if (typeof document !== 'undefined' && typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage) {
    document.documentElement.lang = chrome.i18n.getUILanguage();
  }
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((element) => {
    const key = element.dataset.i18n;
    if (!key) return;
    const message = t(key);
    if (message) element.textContent = message;
  });
  root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-i18n-placeholder]').forEach((element) => {
    const key = element.dataset.i18nPlaceholder;
    if (!key) return;
    const message = t(key);
    if (message) element.placeholder = message;
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((element) => {
    const key = element.dataset.i18nTitle;
    if (!key) return;
    const message = t(key);
    if (message) element.title = message;
  });
}
