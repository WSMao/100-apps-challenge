import { describe, expect, it } from 'vitest';
import { keyOf } from './keys';

const press = (init: KeyboardEventInit) => keyOf(new KeyboardEvent('keydown', init));

describe('keyOf', () => {
  it('reads the key by where it sits when an input method types something else', () => {
    expect(press({ key: '【', code: 'BracketLeft' })).toBe('[');
    expect(press({ key: '】', code: 'BracketRight' })).toBe(']');
    expect(press({ key: 'Process', code: 'KeyV' })).toBe('v');
    expect(press({ key: 'Process', code: 'Digit0' })).toBe('0');
    expect(press({ key: '＝', code: 'Equal' })).toBe('=');
  });

  it('falls back to the character for every other key', () => {
    expect(press({ key: 'Escape', code: 'Escape' })).toBe('escape');
    expect(press({ key: 'A' })).toBe('a');
  });
});
