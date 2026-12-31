import { useEffect } from 'react';
import { resolveLocale, setLocale } from '../i18n';
import type { PixelsApi } from '../ipc/pixels';
import { parseSettings } from './settings';

/**
 * For a window that does not own the settings: the saved language when it opens, then
 * whatever the editor switches to.
 */
export function useFollowLanguage(api: PixelsApi) {
  useEffect(() => {
    let changed = false;
    const listening = api.onLanguageChanged((locale) => {
      changed = true;
      setLocale(locale);
    });
    // An unreadable file leaves the system's language.
    void api.loadSettings().then(
      (file) => {
        const { language } = parseSettings(file, api.platform);
        if (!changed) setLocale(resolveLocale(language, navigator.languages));
      },
      () => {},
    );
    return () => void listening.then((stop) => stop());
  }, [api]);
}
