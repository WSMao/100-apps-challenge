import { describe, expect, it } from 'vitest';
import en from './en.json';
import { resolveLocale } from './index';
import zhTW from './zh-TW.json';

describe('resolveLocale', () => {
  it.each([
    [['zh-TW'], 'zh-TW'],
    [['zh-Hant-HK', 'en-US'], 'zh-TW'],
    [['zh-CN'], 'zh-TW'],
    [['en-GB', 'zh-TW'], 'en'],
    [['ja-JP', 'zh-TW'], 'zh-TW'],
    [['ja-JP'], 'en'],
    [[], 'en'],
  ])('follows the system languages %j', (languages, locale) => {
    expect(resolveLocale('system', languages)).toBe(locale);
  });

  it('prefers the chosen language', () => {
    expect(resolveLocale('en', ['zh-TW'])).toBe('en');
  });
});

it('both tables have the same keys and the same parameters', () => {
  const shape = (table: Record<string, string>) =>
    Object.entries(table)
      .map(([key, text]) => `${key} ${(text.match(/\{\w+\}/g) ?? []).sort()}`)
      .sort();

  expect(shape(en)).toEqual(shape(zhTW));
});
