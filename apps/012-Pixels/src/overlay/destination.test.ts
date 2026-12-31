import { describe, expect, it } from 'vitest';
import type { Modifier } from '../settings/settings';
import { destination } from './destination';

const configured = { clipboard: 'ctrl', toolbar: 'alt' } as const;
const editor = { copy: false, show: 'editor' };
const clipboard = { copy: true, show: 'none' };
const toolbar = { copy: false, show: 'toolbar' };
const both = { copy: true, show: 'toolbar' };

describe('destination', () => {
  const cases: [string, Modifier[], Modifier[], object][] = [
    ['nothing held', [], [], editor],
    ['the clipboard modifier', ['ctrl'], [], clipboard],
    ['the toolbar modifier', ['alt'], [], toolbar],
    ['both', ['ctrl', 'alt'], [], both],
    ['other keys', ['shift', 'meta'], [], editor],
    // Windows full screen, Ctrl+Shift+3: the Ctrl is part of the shortcut.
    ['only the shortcut', ['ctrl', 'shift'], ['ctrl', 'shift'], editor],
    ['the shortcut and Alt', ['ctrl', 'shift', 'alt'], ['ctrl', 'shift'], toolbar],
    ['a shortcut that has Alt, plus Ctrl', ['alt', 'ctrl'], ['alt'], clipboard],
  ];

  it.each(cases)('with %s held', (_, held, hotkey, expected) => {
    expect(destination(held, hotkey, configured)).toEqual(expected);
  });

  it('follows the configured modifiers', () => {
    const swapped = { clipboard: 'shift', toolbar: 'meta' } as const;

    expect(destination(['shift'], [], swapped)).toEqual(clipboard);
    expect(destination(['meta'], [], swapped)).toEqual(toolbar);
    expect(destination(['ctrl'], [], swapped)).toEqual(editor);
  });
});
