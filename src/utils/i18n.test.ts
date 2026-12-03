/** 校验中英文扩展语言包完整性、商店描述长度限制与 popup 模板键覆盖。 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');

function readLocale(locale: 'zh_CN' | 'en'): Record<string, { message: string; description?: string }> {
  return JSON.parse(readFileSync(resolve(ROOT, `_locales/${locale}/messages.json`), 'utf8'));
}

describe('扩展语言包 _locales 完整性', () => {
  const zh = readLocale('zh_CN');
  const en = readLocale('en');

  it('zh_CN 与 en 的键集合完全一致且均不为空', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
    for (const [key, entry] of Object.entries(zh)) {
      expect(entry.message.trim(), `zh_CN.${key}`).not.toBe('');
      expect(en[key].message.trim(), `en.${key}`).not.toBe('');
    }
  });

  it('扩展描述不超过 Chrome Web Store 132 字符限制', () => {
    expect(zh.extensionDescription.message.length).toBeLessThanOrEqual(132);
    expect(en.extensionDescription.message.length).toBeLessThanOrEqual(132);
  });

  it('popup.html 引用的所有 data-i18n 键均存在于中英文语言包', () => {
    const html = readFileSync(resolve(ROOT, 'src/popup.html'), 'utf8');
    const keys = [...html.matchAll(/data-i18n(?:-(?:placeholder|title))?="([^"]+)"/g)].map(match => match[1]);
    expect(keys.length).toBeGreaterThan(10);
    for (const key of keys) {
      expect(zh, `zh_CN 缺少 ${key}`).toHaveProperty(key);
      expect(en, `en 缺少 ${key}`).toHaveProperty(key);
    }
  });
});
