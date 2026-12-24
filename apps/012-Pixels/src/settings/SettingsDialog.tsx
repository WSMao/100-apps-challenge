import { useEffect, useState } from 'react';
import { LANGUAGE_NAMES, LOCALES, useT, type Message } from '../i18n';
import type { PixelsApi } from '../ipc/pixels';
import {
  ACTIONS,
  MODIFIERS,
  type Action,
  type DestinationChoice,
  type ImageFormat,
  type Modifier,
  type Settings,
} from './settings';
import { ShortcutField } from './ShortcutField';
import {
  addModifier,
  destinationWarnings,
  label,
  modifierLabel,
  takenBySystem,
  type DestinationWarning,
} from './shortcuts';
import { SystemShortcutGuide } from './SystemShortcutGuide';
import type { useSettings } from './useSettings';
import './settings.css';

type Props = ReturnType<typeof useSettings> & {
  api: PixelsApi;
  settings: Settings;
  onClose(): void;
};

export function SettingsDialog(props: Props) {
  const { api, settings, update, failures, onClose } = props;
  const { platform } = api;
  const t = useT();
  const hotKeys = useSystemHotKeys(api);
  const autostart = useAutostart(api, update);

  const taken =
    platform === 'macos' &&
    hotKeys !== undefined &&
    Object.values(settings.shortcuts).some((s) => s !== null && takenBySystem(s, hotKeys));
  const warnings = hotKeys === undefined ? [] : destinationWarnings(settings, platform, hotKeys);

  function bind(action: Action, shortcut: string | null) {
    update({ shortcuts: { ...settings.shortcuts, [action]: shortcut } });
  }

  function hold(destination: DestinationChoice, modifier: Modifier) {
    const next = { ...settings.destinationModifiers };
    const other: DestinationChoice = destination === 'clipboard' ? 'toolbar' : 'clipboard';
    // The two must differ, or one of them could never be picked.
    if (next[other] === modifier) next[other] = next[destination];
    next[destination] = modifier;
    update({ destinationModifiers: next });
  }

  function warning({ destination, action, reason }: DestinationWarning): string {
    const shortcut = settings.shortcuts[action]!;
    const modifier = modifierLabel(settings.destinationModifiers[destination], platform);
    const name = t(`action.${action}`);
    if (reason === 'held') {
      const params = { action: name, shortcut: label(shortcut, platform), modifier };
      return t(`settings.${destination}Held`, params);
    }
    const combined = addModifier(shortcut, settings.destinationModifiers[destination]);
    const params = { action: name, shortcut: label(combined, platform), modifier };
    return t('settings.systemTakes', params);
  }

  return (
    <div className="settings-backdrop">
      <div className="settings" role="dialog" aria-modal="true" aria-label={t('settings.title')}>
        <header>
          <h2>{t('settings.title')}</h2>
          <button type="button" className="primary" onClick={onClose}>
            {t('settings.done')}
          </button>
        </header>
        {props.error && <p role="alert">{t(...props.error)}</p>}

        <h3>{t('settings.shortcuts')}</h3>
        <ul className="shortcuts">
          {ACTIONS.map((action) => (
            <li key={action}>
              <span>{t(`action.${action}`)}</span>
              <ShortcutField
                name={t(`action.${action}`)}
                platform={platform}
                shortcut={settings.shortcuts[action]}
                onChange={(shortcut) => bind(action, shortcut)}
                onRecordStart={() => void props.suspendShortcuts()}
                onRecordEnd={() => void props.resumeShortcuts()}
              />
              {failures.some((failure) => failure.action === action) && (
                <span role="alert">{t('settings.registerFailed')}</span>
              )}
            </li>
          ))}
        </ul>
        {taken && <SystemShortcutGuide onOpenSettings={() => void api.openKeyboardSettings()} />}

        <h3>{t('settings.destinations')}</h3>
        {(['clipboard', 'toolbar'] as const).map((destination) => (
          <label key={destination}>
            {t(`settings.${destination}Modifier`)}
            <select
              value={settings.destinationModifiers[destination]}
              onChange={(e) => hold(destination, e.target.value as Modifier)}
            >
              {MODIFIERS.map((modifier) => (
                <option key={modifier} value={modifier}>
                  {modifierLabel(modifier, platform)}
                </option>
              ))}
            </select>
          </label>
        ))}
        {warnings.map((w) => (
          <p key={`${w.destination}-${w.action}`} className="warning">
            {warning(w)}
          </p>
        ))}

        <h3>{t('settings.saving')}</h3>
        <p>
          {t('settings.saveFolder', {
            folder: settings.saveFolder ?? t('settings.picturesFolder'),
          })}
        </p>
        <div className="row-actions">
          <button
            type="button"
            onClick={() =>
              void api.pickFolder().then((folder) => folder && update({ saveFolder: folder }))
            }
          >
            {t('settings.pickFolder')}
          </button>
          <button
            type="button"
            disabled={settings.saveFolder === null}
            onClick={() => update({ saveFolder: null })}
          >
            {t('settings.resetFolder')}
          </button>
        </div>
        <label>
          {t('settings.filenamePattern')}
          <input
            // Uncontrolled: an empty field on the way to a new rule is not saved.
            defaultValue={settings.filenamePattern}
            onChange={(e) => e.target.value && update({ filenamePattern: e.target.value })}
          />
        </label>
        <p className="hint">{t('settings.filenameHelp')}</p>
        <label>
          {t('settings.format')}
          <select
            value={settings.format}
            onChange={(e) => update({ format: e.target.value as ImageFormat })}
          >
            <option value="png">PNG</option>
            <option value="jpg">JPG</option>
          </select>
        </label>

        <label>
          {t('settings.language')}
          <select
            value={settings.language}
            onChange={(e) => update({ language: e.target.value as Settings['language'] })}
          >
            <option value="system">{t('settings.languageSystem')}</option>
            {LOCALES.map((locale) => (
              <option key={locale} value={locale}>
                {LANGUAGE_NAMES[locale]}
              </option>
            ))}
          </select>
        </label>

        <h3>{t('settings.startup')}</h3>
        <label className="check">
          <input
            type="checkbox"
            checked={autostart.enabled}
            onChange={(e) => void autostart.set(e.target.checked)}
          />
          {t('settings.autostart')}
        </label>
        {autostart.error && <p role="alert">{t(...autostart.error)}</p>}
      </div>
    </div>
  );
}

/**
 * The macOS shortcut table, `undefined` until read. Read again when the window regains
 * focus, which is when the user comes back from System Settings.
 */
function useSystemHotKeys(api: PixelsApi) {
  const [hotKeys, setHotKeys] = useState<string | null>();
  useEffect(() => {
    const read = () =>
      void api
        .systemScreenshotHotkeys()
        .catch(() => null)
        .then(setHotKeys);
    read();
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, [api]);
  return hotKeys;
}

/** The system holds the real state; the file only records the choice. */
function useAutostart(api: PixelsApi, update: (change: Partial<Settings>) => void) {
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState<Message | null>(null);

  useEffect(() => {
    api.autostartEnabled().then(setEnabled, (reason) => setError(['error.readAutostart', { reason }]));
  }, [api]);

  async function set(next: boolean) {
    try {
      await api.setAutostart(next);
    } catch (reason) {
      setError(['error.setAutostart', { reason }]);
      return;
    }
    setError(null);
    setEnabled(next);
    update({ autostart: next });
  }

  return { enabled, error, set };
}
