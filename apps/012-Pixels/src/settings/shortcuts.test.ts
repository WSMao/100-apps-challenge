import { describe, expect, it } from 'vitest';
import { defaultSettings } from './settings';
import { destinationWarnings, fromKey, label, takenBySystem } from './shortcuts';

const press = (code: string, held: Partial<KeyboardEventInit> = {}) =>
  new KeyboardEvent('keydown', { code, ...held });

/** The shape of macOS `AppleSymbolicHotKeys`: id 29 is Ctrl+Cmd+Shift+3, 30 Cmd+Shift+4. */
const system = (entries: Record<string, { enabled: boolean; parameters?: number[] }>) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(entries).map(([id, { enabled, parameters }]) => [
        id,
        { enabled, ...(parameters && { value: { type: 'standard', parameters } }) },
      ]),
    ),
  );
const allOff = system({
  28: { enabled: false },
  29: { enabled: false },
  30: { enabled: false },
  31: { enabled: false },
});

describe('fromKey', () => {
  it('writes modifiers in a fixed order, then the physical key', () => {
    const held = { metaKey: true, shiftKey: true, altKey: true, ctrlKey: true };

    expect(fromKey(press('Digit4', held))).toBe('Control+Alt+Shift+Super+Digit4');
    expect(fromKey(press('F6'))).toBe('F6');
  });

  it('is not a shortcut yet while only modifiers are down, or for a bare key', () => {
    expect(fromKey(press('ShiftLeft', { shiftKey: true }))).toBeNull();
    expect(fromKey(press('MetaRight', { metaKey: true }))).toBeNull();
    expect(fromKey(press('KeyA'))).toBeNull();
    expect(fromKey(press('KeyA', { shiftKey: true }))).toBeNull();
  });
});

it('labels a shortcut the way each platform names its keys', () => {
  expect(label('Super+Shift+Digit4', 'macos')).toBe('Shift+Cmd+4');
  expect(label('Control+Alt+KeyR', 'macos')).toBe('Ctrl+Option+R');
  expect(label('Control+Super+F6', 'windows')).toBe('Ctrl+Win+F6');
});

describe('takenBySystem', () => {
  it('treats a missing entry as the enabled system default', () => {
    expect(takenBySystem('Super+Shift+Digit3', '{}')).toBe(true);
    expect(takenBySystem('Super+Shift+Digit4', null)).toBe(true);
    expect(takenBySystem('Control+Shift+Super+Digit4', '{}')).toBe(true);
    expect(takenBySystem('Super+Shift+Digit5', '{}')).toBe(false);
  });

  it('is free once the system shortcut is turned off', () => {
    expect(takenBySystem('Super+Shift+Digit3', allOff)).toBe(false);
  });

  it('follows a system shortcut that was moved to another key', () => {
    // Keycode 22 is the 6 key, 0x120000 is Cmd+Shift.
    const moved = system({ 28: { enabled: true, parameters: [54, 22, 0x120000] } });

    expect(takenBySystem('Shift+Super+Digit6', moved)).toBe(true);
    expect(takenBySystem('Super+Shift+Digit3', moved)).toBe(false);
  });
});

describe('destinationWarnings', () => {
  it('is quiet for the macOS defaults once the system shortcuts are off', () => {
    expect(destinationWarnings(defaultSettings('macos'), 'macos', allOff)).toEqual([]);
  });

  it('says when a capture shortcut already holds a destination modifier', () => {
    expect(destinationWarnings(defaultSettings('windows'), 'windows', null)).toEqual([
      { destination: 'clipboard', action: 'region', reason: 'held' },
      { destination: 'clipboard', action: 'fullScreen', reason: 'held' },
    ]);
  });

  it('says when adding the modifier makes a macOS system shortcut', () => {
    expect(destinationWarnings(defaultSettings('macos'), 'macos', '{}')).toEqual([
      { destination: 'clipboard', action: 'region', reason: 'system' },
      { destination: 'clipboard', action: 'fullScreen', reason: 'system' },
    ]);
  });
});
