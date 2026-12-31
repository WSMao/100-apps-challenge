/**
 * The settings file: its shape and defaults. Pure; reading and writing it is the call
 * layer's job. Every field may be missing from the file, so older files keep working.
 */
import type { Style } from '../annotation/document';
import { LOCALES, type Locale } from '../i18n';

export type Platform = 'macos' | 'windows';

/** Everything that can have a global shortcut; mirrors `Action` in `shell/shortcuts.rs`. */
export const ACTIONS = [
  'region',
  'window',
  'fullScreen',
  'ruler',
  'protractor',
  'crosshair',
  'colorPicker',
  'whiteboard',
] as const;
export type Action = (typeof ACTIONS)[number];

/** `Control+Alt+Shift+Super+<KeyboardEvent.code>`, or `null` when unbound. */
export type Shortcuts = Record<Action, string | null>;

export const MODIFIERS = ['ctrl', 'alt', 'shift', 'meta'] as const;
export type Modifier = (typeof MODIFIERS)[number];

/** What can be asked of a capture besides the editor window, each by a held key. */
export type DestinationChoice = 'clipboard' | 'toolbar';

export type ImageFormat = 'png' | 'jpg';

export interface Settings {
  shortcuts: Shortcuts;
  destinationModifiers: Record<DestinationChoice, Modifier>;
  /** `null` is the Pixels folder inside the system pictures folder. */
  saveFolder: string | null;
  filenamePattern: string;
  format: ImageFormat;
  autostart: boolean;
  language: Locale | 'system';
  /** What the editor was last drawing with. */
  style: Style;
  /** Picked colors as `#RRGGBB`, newest first. */
  palette: string[];
}

export function defaultSettings(platform: Platform): Settings {
  const primary = platform === 'macos' ? 'Super' : 'Control';
  return {
    shortcuts: {
      region: `${primary}+Shift+Digit4`,
      window: null,
      fullScreen: `${primary}+Shift+Digit3`,
      ruler: null,
      protractor: null,
      crosshair: null,
      colorPicker: null,
      whiteboard: null,
    },
    destinationModifiers: { clipboard: 'ctrl', toolbar: 'alt' },
    saveFolder: null,
    filenamePattern: 'Pixels_{date}_{time}_{n}',
    format: 'png',
    autostart: false,
    language: 'system',
    style: { color: '#e5484d', width: 6, fontSize: 24 },
    palette: [],
  };
}

type Check = (value: unknown) => boolean;

const isString: Check = (v) => typeof v === 'string';
const isNullableString: Check = (v) => v === null || isString(v);
const isPositive: Check = (v) => typeof v === 'number' && v > 0;
const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const isLanguage: Check = (v) => v === 'system' || (LOCALES as readonly unknown[]).includes(v);
const isModifier: Check = (v) => (MODIFIERS as readonly unknown[]).includes(v);

const object = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** `defaults`, overridden by the fields of `value` that pass `check`. */
function merge<T extends object>(defaults: T, value: unknown, check: Check): T {
  const given = object(value);
  const merged = { ...defaults } as Record<string, unknown>;
  for (const key of Object.keys(merged)) {
    if (key in given && check(given[key])) merged[key] = given[key];
  }
  return merged as T;
}

export function parseSettings(file: string | null, platform: Platform): Settings {
  const defaults = defaultSettings(platform);
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(file ?? 'null');
  } catch {
    // A damaged file must not stop the app.
  }
  const given = object(parsed);
  const pick = <K extends keyof Settings>(key: K, check: Check): Settings[K] =>
    check(given[key]) ? (given[key] as Settings[K]) : defaults[key];
  const style = object(given.style);
  return {
    ...given,
    shortcuts: merge(defaults.shortcuts, given.shortcuts, isNullableString),
    destinationModifiers: merge(
      defaults.destinationModifiers,
      given.destinationModifiers,
      isModifier,
    ),
    saveFolder: pick('saveFolder', isNullableString),
    filenamePattern: pick('filenamePattern', (v) => isString(v) && v !== ''),
    format: pick('format', (v) => v === 'png' || v === 'jpg'),
    autostart: pick('autostart', (v) => typeof v === 'boolean'),
    language: pick('language', isLanguage),
    style: {
      color: isString(style.color) ? (style.color as string) : defaults.style.color,
      ...merge({ width: defaults.style.width, fontSize: defaults.style.fontSize }, style, isPositive),
      // Absent from the file until mosaic or blur has been adjusted.
      ...(isPositive(style.strength) && { strength: style.strength as number }),
    },
    palette: Array.isArray(given.palette) ? given.palette.filter(isColor) : defaults.palette,
  };
}
