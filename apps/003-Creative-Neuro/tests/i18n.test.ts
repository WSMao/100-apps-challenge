/**
 * #189 — Interface language: English and Traditional Chinese, chosen from the browser's languages
 * unless the user picked one in Settings (remembered in this browser).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  detectLanguage,
  languagePreference,
  messages,
  resolveLanguage,
  setLanguagePreference,
  initLanguage,
  refreshLanguage,
} from '../src/i18n/index.ts';
import { en } from '../src/i18n/en.ts';
import { zhTW } from '../src/i18n/zh-TW.ts';

describe('#189 choosing the language', () => {
  it('Traditional Chinese for zh-TW, zh-Hant and zh-HK/MO browsers; English otherwise', () => {
    expect(detectLanguage(['zh-TW', 'en'])).toBe('zh-TW');
    expect(detectLanguage(['zh-Hant-HK'])).toBe('zh-TW');
    expect(detectLanguage(['zh-HK'])).toBe('zh-TW');
    expect(detectLanguage(['zh-MO'])).toBe('zh-TW');
    expect(detectLanguage(['zh-CN', 'zh-TW'])).toBe('en'); // first preference wins
    expect(detectLanguage(['en-US'])).toBe('en');
    expect(detectLanguage(['fr'])).toBe('en');
    expect(detectLanguage([])).toBe('en');
  });

  it('"system" follows the browser; an explicit choice overrides it', () => {
    expect(resolveLanguage('system', ['zh-TW'])).toBe('zh-TW');
    expect(resolveLanguage('en', ['zh-TW'])).toBe('en');
    expect(resolveLanguage('zh-TW', ['en'])).toBe('zh-TW');
  });
});

describe('#189 switching', () => {
  const storage = new Map<string, string>();
  const fakeStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  };

  beforeEach(() => {
    storage.clear();
    initLanguage({ storage: fakeStorage, browserLanguages: ['en-US'] });
  });

  it('serves the chosen table and remembers the choice', () => {
    expect(messages()).toBe(en);
    setLanguagePreference('zh-TW');
    expect(messages()).toBe(zhTW);
    expect(languagePreference.get()).toBe('zh-TW');

    initLanguage({ storage: fakeStorage, browserLanguages: ['en-US'] });
    expect(messages()).toBe(zhTW);
  });

  it('back to "system" follows the browser again', () => {
    setLanguagePreference('zh-TW');
    setLanguagePreference('system');
    expect(messages()).toBe(en);
  });

  it('follows a choice another tab made, and the browser languages when on "system"', () => {
    storage.set('creative-neuro:language', 'zh-TW'); // written by another tab
    refreshLanguage();
    expect(messages()).toBe(zhTW);

    storage.set('creative-neuro:language', 'system');
    refreshLanguage(['zh-HK']); // the browser language changed meanwhile
    expect(messages()).toBe(zhTW);
    refreshLanguage(['en-GB']);
    expect(messages()).toBe(en);
  });

  it('works without storage (private mode)', () => {
    initLanguage({ storage: null, browserLanguages: ['zh-TW'] });
    expect(messages()).toBe(zhTW);
    setLanguagePreference('en');
    expect(messages()).toBe(en);
  });
});

describe('#189 the tables', () => {
  const shape = (table: unknown, path = ''): string[] =>
    Object.entries(table as Record<string, unknown>).flatMap(([key, value]) =>
      value && typeof value === 'object' ? shape(value, `${path}${key}.`) : [`${path}${key}:${typeof value}`]
    );

  it('Traditional Chinese has every entry English has, of the same kind', () => {
    expect(shape(zhTW).sort()).toEqual(shape(en).sort());
  });

  it('no entry is empty', () => {
    const empty = (table: unknown, path = ''): string[] =>
      Object.entries(table as Record<string, unknown>).flatMap(([key, value]) =>
        value && typeof value === 'object'
          ? empty(value, `${path}${key}.`)
          : typeof value === 'string' && !value.trim()
          ? [`${path}${key}`]
          : []
      );
    expect(empty(en)).toEqual([]);
    expect(empty(zhTW)).toEqual([]);
  });
});
