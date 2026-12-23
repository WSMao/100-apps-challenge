import { useCallback, useEffect, useRef, useState } from 'react';
import type { PixelsApi, ShortcutFailure } from '../ipc/pixels';
import { parseSettings, type Settings, type Shortcuts } from './settings';

/**
 * The settings of this run, and the one place that writes the file. Also keeps the
 * global shortcuts registered, so it must live as long as the app does.
 */
export function useSettings(api: PixelsApi) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [failures, setFailures] = useState<ShortcutFailure[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Read by `update`, so that two changes in one render do not lose the first.
  const latest = useRef<Settings | null>(null);

  const register = useCallback(
    async (shortcuts: Partial<Shortcuts>) => {
      try {
        setFailures(await api.applyShortcuts(shortcuts));
      } catch (reason) {
        setError(`無法註冊快捷鍵：${reason}`);
      }
    },
    [api],
  );

  useEffect(() => {
    let stale = false;
    async function load() {
      // An unreadable file gives the defaults, and is left alone until something changes.
      const file = await api.loadSettings().catch((reason) => {
        setError(`無法讀取設定：${reason}`);
        return null;
      });
      if (stale) return;
      latest.current = parseSettings(file, api.platform);
      setSettings(latest.current);
      await register(latest.current.shortcuts);
    }
    void load();
    return () => {
      stale = true;
    };
  }, [api, register]);

  /** Does nothing until the file is read, which must not be overwritten with defaults. */
  const update = useCallback(
    (next: Partial<Settings> | ((current: Settings) => Partial<Settings>)) => {
      if (!latest.current) return;
      const change = typeof next === 'function' ? next(latest.current) : next;
      latest.current = { ...latest.current, ...change };
      setSettings(latest.current);
      if (change.shortcuts) void register(change.shortcuts);
      api
        .saveSettings(JSON.stringify(latest.current, null, 2))
        .catch((reason) => setError(`無法儲存設定：${reason}`));
    },
    [api, register],
  );

  /** Releases the shortcuts, so that pressing one reaches this window. */
  const suspendShortcuts = useCallback(() => register({}), [register]);
  const resumeShortcuts = useCallback(
    () => register(latest.current?.shortcuts ?? {}),
    [register],
  );

  return { settings, update, failures, error, suspendShortcuts, resumeShortcuts };
}
