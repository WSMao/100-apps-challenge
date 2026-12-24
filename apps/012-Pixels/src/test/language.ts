import { beforeEach } from 'vitest';
import { setLocale } from '../i18n';

/** The system language of a test: Traditional Chinese, unless the test says otherwise. */
export function systemLanguage(...languages: string[]) {
  if (typeof navigator === 'undefined') return;
  Object.defineProperty(navigator, 'languages', { configurable: true, get: () => languages });
}

beforeEach(() => systemLanguage('zh-TW'));
beforeEach(() => {
  if (typeof document !== 'undefined') setLocale(null);
});
