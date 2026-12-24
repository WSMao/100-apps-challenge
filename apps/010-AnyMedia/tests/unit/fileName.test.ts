import { describe, expect, it } from 'vitest';
import { affixProblem, plainFileName, styledName, titleInFileName } from '../../shared/fileName.ts';

const now = new Date(2026, 0, 5, 23, 59);

describe('naming a saved file', () => {
  it('is the title alone unless told otherwise', () => {
    expect(styledName('Title', plainFileName, now, 1)).toBe('Title');
  });

  it('puts the local day first, then the prefix, the title and the suffix', () => {
    expect(styledName('Title', { prefix: 'a-', title: '', suffix: '-b', date: true, number: false }, now, 1)).toBe('2026-01-05 a-Title-b');
  });

  it('uses the title that was set in place of the video\'s own', () => {
    expect(styledName('Title', { ...plainFileName, prefix: 'a-', title: ' 我的 ' }, now, 1)).toBe('a-我的');
    expect(styledName('Title', { ...plainFileName, title: '  ' }, now, 1)).toBe('Title');
  });

  it('ends with the number, after the suffix', () => {
    expect(styledName('Title', { ...plainFileName, suffix: '-b', number: true }, now, 12)).toBe('Title-b 12');
  });

  it('shortens a long title, never the rest, and never splits a character', () => {
    const name = styledName('😀'.repeat(100), { prefix: '前'.repeat(20), title: '', suffix: '後'.repeat(20), date: true, number: false }, now, 1);

    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(225);
    expect(name).toMatch(/^2026-01-05 前{20}(😀)+後{20}$/u);
  });
});

describe('a title typed by hand', () => {
  it.each([
    ['a/b: c?', 'a⧸b： c？'],
    ['../x', '_.⧸x'],
    ['  a\nb ', 'a b'],
    [' \t', ''],
  ])('%j becomes %j', (typed, name) => expect(titleInFileName(typed)).toBe(name));
});

describe('text for a file name', () => {
  it.each(['', '旅行 - ', 'a.b_(1)'])('accepts %j', (text) => expect(affixProblem(text)).toBeNull());
  it.each(['a/b', 'a:b', 'a\\b', 'a\n', 'x'.repeat(21)])('refuses %j', (text) => expect(affixProblem(text)).not.toBeNull());
});
