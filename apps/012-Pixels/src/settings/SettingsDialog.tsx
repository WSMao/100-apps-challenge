import { useEffect, useState } from 'react';
import type { PixelsApi } from '../ipc/pixels';
import {
  ACTIONS,
  MODIFIERS,
  type Action,
  type Destination,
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

const ACTION_NAMES: Record<Action, string> = {
  region: '範圍截圖',
  window: '視窗截圖',
  fullScreen: '全螢幕截圖',
  ruler: '像素尺',
  protractor: '量角器',
  crosshair: '十字準星',
  colorPicker: '取色器',
};

const DESTINATIONS: Record<Destination, { field: string; effect: string }> = {
  clipboard: { field: '複製的修飾鍵', effect: '複製' },
  toolbar: { field: '顯示工具列的修飾鍵', effect: '顯示工具列' },
};

type Props = ReturnType<typeof useSettings> & {
  api: PixelsApi;
  settings: Settings;
  onClose(): void;
};

export function SettingsDialog(props: Props) {
  const { api, settings, update, failures, onClose } = props;
  const { platform } = api;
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

  function hold(destination: Destination, modifier: Modifier) {
    const next = { ...settings.destinationModifiers };
    const other: Destination = destination === 'clipboard' ? 'toolbar' : 'clipboard';
    // The two must differ, or one of them could never be picked.
    if (next[other] === modifier) next[other] = next[destination];
    next[destination] = modifier;
    update({ destinationModifiers: next });
  }

  function warning({ destination, action, reason }: DestinationWarning): string {
    const shortcut = settings.shortcuts[action]!;
    const modifier = modifierLabel(settings.destinationModifiers[destination], platform);
    const { effect } = DESTINATIONS[destination];
    if (reason === 'held') {
      return `${ACTION_NAMES[action]}的 ${label(shortcut, platform)} 已包含 ${modifier}，按它不會${effect}。`;
    }
    const combined = addModifier(shortcut, settings.destinationModifiers[destination]);
    return `${label(combined, platform)} 是系統截圖快捷鍵，${ACTION_NAMES[action]}時按住 ${modifier} 會被系統攔走。`;
  }

  return (
    <div className="settings-backdrop">
      <div className="settings" role="dialog" aria-modal="true" aria-label="設定">
        <header>
          <h2>設定</h2>
          <button type="button" onClick={onClose}>
            完成
          </button>
        </header>
        {props.error && <p role="alert">{props.error}</p>}

        <h3>快捷鍵</h3>
        <ul className="shortcuts">
          {ACTIONS.map((action) => (
            <li key={action}>
              <span>{ACTION_NAMES[action]}</span>
              <ShortcutField
                name={ACTION_NAMES[action]}
                platform={platform}
                shortcut={settings.shortcuts[action]}
                onChange={(shortcut) => bind(action, shortcut)}
                onRecordStart={() => void props.suspendShortcuts()}
                onRecordEnd={() => void props.resumeShortcuts()}
              />
              {failures.some((failure) => failure.action === action) && (
                <span role="alert">註冊失敗，可能與其他 App 或系統衝突</span>
              )}
            </li>
          ))}
        </ul>
        {taken && <SystemShortcutGuide onOpenSettings={() => void api.openKeyboardSettings()} />}

        <h3>截圖時按住修飾鍵</h3>
        {(Object.keys(DESTINATIONS) as Destination[]).map((destination) => (
          <label key={destination}>
            {DESTINATIONS[destination].field}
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

        <h3>存檔</h3>
        <p>預設存檔位置：{settings.saveFolder ?? '圖片資料夾中的 Pixels（預設）'}</p>
        <div>
          <button
            type="button"
            onClick={() =>
              void api.pickFolder().then((folder) => folder && update({ saveFolder: folder }))
            }
          >
            選擇資料夾…
          </button>
          <button
            type="button"
            disabled={settings.saveFolder === null}
            onClick={() => update({ saveFolder: null })}
          >
            改回預設資料夾
          </button>
        </div>
        <label>
          檔名規則
          <input
            // Uncontrolled: an empty field on the way to a new rule is not saved.
            defaultValue={settings.filenamePattern}
            onChange={(e) => e.target.value && update({ filenamePattern: e.target.value })}
          />
        </label>
        <p>可用 {'{date}'}、{'{time}'} 與流水號 {'{n}'}。</p>
        <label>
          預設格式
          <select
            value={settings.format}
            onChange={(e) => update({ format: e.target.value as ImageFormat })}
          >
            <option value="png">PNG</option>
            <option value="jpg">JPG</option>
          </select>
        </label>

        <h3>啟動</h3>
        <label>
          <input
            type="checkbox"
            checked={autostart.enabled}
            onChange={(e) => void autostart.set(e.target.checked)}
          />
          開機時自動啟動
        </label>
        {autostart.error && <p role="alert">{autostart.error}</p>}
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
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.autostartEnabled().then(setEnabled, (reason) => setError(`無法讀取開機自動啟動：${reason}`));
  }, [api]);

  async function set(next: boolean) {
    try {
      await api.setAutostart(next);
    } catch (reason) {
      setError(`無法變更開機自動啟動：${reason}`);
      return;
    }
    setError(null);
    setEnabled(next);
    update({ autostart: next });
  }

  return { enabled, error, set };
}
