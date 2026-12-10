/**
 * Interface language (#189): English and Traditional Chinese string tables. A component reads the
 * current table with `useMessages()` (and re-renders when the language changes); other code calls
 * `messages()` at the moment it shows text. The choice is "system" (the browser's languages) or an
 * explicit language, remembered in this browser's localStorage. See ADR-0009.
 */

import { observableValue, useObservable } from '../utils/observableValue.ts';
import { en, type Messages } from './en.ts';
import { zhTW } from './zh-TW.ts';

export type { Messages };
export type Language = 'en' | 'zh-TW';
export type LanguagePreference = 'system' | Language;

const TABLES: Record<Language, Messages> = { en, 'zh-TW': zhTW };
const STORAGE_KEY = 'creative-neuro:language';

interface PreferenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Traditional Chinese for zh-TW / zh-Hant / zh-HK / zh-MO as the first preference; else English. */
export function detectLanguage(browserLanguages: readonly string[]): Language {
  const first = browserLanguages[0]?.toLowerCase() ?? '';
  return /^zh-(tw|hk|mo|hant)\b/.test(first) ? 'zh-TW' : 'en';
}

export function resolveLanguage(preference: LanguagePreference, browserLanguages: readonly string[]): Language {
  return preference === 'system' ? detectLanguage(browserLanguages) : preference;
}

const isPreference = (value: unknown): value is LanguagePreference =>
  value === 'system' || value === 'en' || value === 'zh-TW';

let storage: PreferenceStorage | null = null;
let browserLanguages: readonly string[] = [];

export const languagePreference = observableValue<LanguagePreference>('system');
const language = observableValue<Language>('en');

const apply = () => {
  const next = resolveLanguage(languagePreference.get(), browserLanguages);
  language.set(next);
  if (typeof document !== 'undefined') document.documentElement.lang = next;
};

/** Reads the remembered choice (startup; tests pass their own storage and browser languages). */
export function initLanguage(env: { storage: PreferenceStorage | null; browserLanguages: readonly string[] }): void {
  storage = env.storage;
  refreshLanguage(env.browserLanguages);
}

/**
 * Re-reads the remembered choice (another tab may have changed it) and, when given, the browser's
 * languages (they may have changed while "system" is chosen).
 */
export function refreshLanguage(languages: readonly string[] = browserLanguages): void {
  browserLanguages = languages;
  let stored: unknown = null;
  try {
    stored = storage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    stored = null; // storage blocked (private mode, sandboxed frame)
  }
  languagePreference.set(isPreference(stored) ? stored : 'system');
  apply();
}

export function setLanguagePreference(preference: LanguagePreference): void {
  languagePreference.set(preference);
  try {
    storage?.setItem(STORAGE_KEY, preference);
  } catch {
    // not remembered; still applies to this page
  }
  apply();
}

/** The current table, for code outside React components (toasts, confirm dialogs, pickers). */
export const messages = (): Messages => TABLES[language.get()];

/** The current table; the component re-renders when the language changes. */
export function useMessages(): Messages {
  return TABLES[useObservable(language)];
}

/** Startup wiring for the browser. */
export function initBrowserLanguage(): void {
  let local: PreferenceStorage | null = null;
  try {
    local = typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    local = null;
  }
  const browserList = () => (typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : []);
  initLanguage({ storage: local, browserLanguages: browserList() });
  if (typeof window === 'undefined') return;
  // Another tab changed the choice; the browser's languages changed (matters for "system").
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) refreshLanguage();
  });
  window.addEventListener('languagechange', () => refreshLanguage(browserList()));
}

/** A color swatch's name in the current language; swatches keep their English name as an id. */
export function colorName(table: Messages, englishName: string): string {
  return (table.colors as Record<string, string>)[englishName] ?? englishName;
}

const MINDMAP_SWATCH_KEYS: Record<string, keyof Messages['mindmap']> = {
  Default: 'swDefault',
  Indigo: 'swIndigo',
  Sky: 'swSky',
  Emerald: 'swEmerald',
  Amber: 'swAmber',
  Rose: 'swRose',
  Slate: 'swSlate',
  Clear: 'swClear',
};

/** A MindMap style swatch's name in the current language (swatches keep their English name as an id). */
export function mindMapSwatchName(table: Messages, englishName: string): string {
  const key = MINDMAP_SWATCH_KEYS[englishName];
  return key ? (table.mindmap[key] as string) : englishName;
}
