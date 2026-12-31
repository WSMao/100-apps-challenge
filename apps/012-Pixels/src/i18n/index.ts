/**
 * The interface strings. `zh-TW.json` and `en.json` hold one flat table each, under the
 * same keys; Rust reads the same files (`src-tauri/src/i18n.rs`).
 *
 * In a component: `const t = useT()`, then `t('some.key', { name })`. Keep keys and
 * parameters in state, not translated text, so that a language switch reaches it.
 */
import { useSyncExternalStore } from 'react';
import en from './en.json';
import zhTW from './zh-TW.json';

export const LOCALES = ['zh-TW', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export type Key = keyof typeof zhTW;
export type Params = Record<string, unknown>;
/** A string to show later, in whatever the language is by then. */
export type Message = readonly [key: Key, params?: Params];
export type Translate = (key: Key, params?: Params) => string;

// Typed as complete: a key missing from a table does not compile.
const TABLES: Record<Locale, Record<Key, string>> = { 'zh-TW': zhTW, en };

/** Each language calls itself by its own name, whatever the interface is in. */
export const LANGUAGE_NAMES: Record<Locale, string> = { 'zh-TW': '繁體中文', en: 'English' };

/** `system` is the first Chinese or English among the system's languages, else English. */
export function resolveLocale(preference: Locale | 'system', languages: readonly string[]): Locale {
  if (preference !== 'system') return preference;
  const first = languages.find((language) => /^(zh|en)\b/i.test(language));
  return first?.toLowerCase().startsWith('zh') ? 'zh-TW' : 'en';
}

let chosen: Locale | null = null;
const listeners = new Set<() => void>();

const current = (): Locale => chosen ?? resolveLocale('system', navigator.languages);

/** Switches every string on the page at once; `null` goes back to the system's language. */
export function setLocale(locale: Locale | null) {
  chosen = locale;
  document.documentElement.lang = current();
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** `{name}` is replaced by `params.name`; braces with no parameter stay as they are. */
function translate(locale: Locale): Translate {
  return (key, params = {}) =>
    TABLES[locale][key].replace(/\{(\w+)\}/g, (braces, name: string) =>
      name in params ? String(params[name]) : braces,
    );
}

const translators = { 'zh-TW': translate('zh-TW'), en: translate('en') };

export function useT(): Translate {
  return translators[useSyncExternalStore(subscribe, current)];
}
