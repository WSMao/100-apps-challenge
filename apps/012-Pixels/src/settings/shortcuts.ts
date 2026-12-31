/** Pure logic about global shortcuts, written as `Control+Alt+Shift+Super+<code>`. */
import type { Action, DestinationChoice, Modifier, Platform, Settings } from './settings';

/** In the order they are written. */
const MODIFIER_TOKENS: readonly [token: string, modifier: Modifier][] = [
  ['Control', 'ctrl'],
  ['Alt', 'alt'],
  ['Shift', 'shift'],
  ['Super', 'meta'],
];

export function modifierLabel(modifier: Modifier, platform: Platform): string {
  const mac = platform === 'macos';
  return {
    ctrl: 'Ctrl',
    alt: mac ? 'Option' : 'Alt',
    shift: 'Shift',
    meta: mac ? 'Cmd' : 'Win',
  }[modifier];
}

function split(shortcut: string): { modifiers: Modifier[]; key: string } {
  const tokens = shortcut.split('+');
  const key = tokens.pop()!;
  const modifiers = MODIFIER_TOKENS.filter(([token]) => tokens.includes(token)).map(([, m]) => m);
  return { modifiers, key };
}

function join(modifiers: readonly Modifier[], key: string): string {
  const tokens = MODIFIER_TOKENS.filter(([, m]) => modifiers.includes(m)).map(([token]) => token);
  return [...tokens, key].join('+');
}

export function addModifier(shortcut: string, modifier: Modifier): string {
  const { modifiers, key } = split(shortcut);
  return join([...modifiers, modifier], key);
}

/** The shortcut a key press stands for, if it can be one. */
export function fromKey(event: KeyboardEvent): string | null {
  const { code } = event;
  if (/^(Control|Alt|Shift|Meta)(Left|Right)$/.test(code) || !code) return null;
  const held: Record<Modifier, boolean> = {
    ctrl: event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
    meta: event.metaKey,
  };
  const modifiers = MODIFIER_TOKENS.map(([, m]) => m).filter((m) => held[m]);
  // A bare key, or Shift with one, would swallow ordinary typing.
  const safe = /^F\d+$/.test(code) || modifiers.some((m) => m !== 'shift');
  return safe ? join(modifiers, code) : null;
}

export function label(shortcut: string, platform: Platform): string {
  const { modifiers, key } = split(shortcut);
  return [
    ...modifiers.map((m) => modifierLabel(m, platform)),
    key.replace(/^(Key|Digit)/, ''),
  ].join('+');
}

/**
 * The macOS screenshot shortcuts that win over an app's: `AppleSymbolicHotKeys` ids, with
 * the `[character, key code, modifier mask]` they have unless the file says otherwise.
 */
const SYSTEM_SCREENSHOTS = {
  28: [51, 20, 0x120000],
  29: [51, 20, 0x160000],
  30: [52, 21, 0x120000],
  31: [52, 21, 0x160000],
};

const MAC_MASKS: Record<Modifier, number> = {
  shift: 0x20000,
  ctrl: 0x40000,
  alt: 0x80000,
  meta: 0x100000,
};

/** macOS virtual key codes of the number row, 0 to 9. */
const MAC_DIGITS = [29, 18, 19, 20, 21, 23, 22, 26, 28, 25];

interface HotKey {
  enabled: boolean;
  value?: { parameters?: number[] };
}

/** `hotKeys` is the system's table as JSON; `null` means it could not be read. */
export function takenBySystem(shortcut: string, hotKeys: string | null): boolean {
  const { modifiers, key } = split(shortcut);
  const digit = /^Digit(\d)$/.exec(key);
  if (!digit) return false;
  const code = MAC_DIGITS[Number(digit[1])];
  const mask = modifiers.reduce((sum, m) => sum | MAC_MASKS[m], 0);
  const table = JSON.parse(hotKeys ?? '{}') as Record<string, HotKey>;
  return Object.entries(SYSTEM_SCREENSHOTS).some(([id, standard]) => {
    const entry = table[id];
    if (entry && !entry.enabled) return false;
    const [, theirCode, theirMask] = entry?.value?.parameters ?? standard;
    return theirCode === code && theirMask === mask;
  });
}

export const CAPTURE_ACTIONS = ['region', 'window', 'fullScreen'] as const satisfies Action[];

export interface DestinationWarning {
  destination: DestinationChoice;
  action: Action;
  /**
   * `held`: the shortcut already has the modifier, so it does not count. `system`: adding
   * it gives a macOS screenshot shortcut.
   */
  reason: 'held' | 'system';
}

export function destinationWarnings(
  { shortcuts, destinationModifiers }: Settings,
  platform: Platform,
  hotKeys: string | null,
): DestinationWarning[] {
  return (['clipboard', 'toolbar'] as const).flatMap((destination) =>
    CAPTURE_ACTIONS.flatMap((action): DestinationWarning[] => {
      const shortcut = shortcuts[action];
      if (!shortcut) return [];
      const added = destinationModifiers[destination];
      if (split(shortcut).modifiers.includes(added)) return [{ destination, action, reason: 'held' }];
      const combined = addModifier(shortcut, added);
      return platform === 'macos' && takenBySystem(combined, hotKeys)
        ? [{ destination, action, reason: 'system' }]
        : [];
    }),
  );
}
