import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import type { Platform } from './settings';
import { fromKey, label } from './shortcuts';

interface Props {
  name: string;
  platform: Platform;
  shortcut: string | null;
  onChange(shortcut: string | null): void;
  onRecordStart(): void;
  onRecordEnd(): void;
}

/** Click, then press the new shortcut; Escape or leaving keeps the old one. */
export function ShortcutField(props: Props) {
  const { name, platform, shortcut, onChange } = props;
  const t = useT();
  const [recording, setRecording] = useState(false);
  const latest = useRef(props);
  latest.current = props;
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!recording) return;
    function onKey(event: KeyboardEvent) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.code !== 'Escape') {
        const next = fromKey(event);
        if (!next) return;
        latest.current.onChange(next);
      }
      setRecording(false);
    }
    const cancel = () => setRecording(false);
    // Not the button's blur: macOS WebKit does not focus a clicked button.
    const cancelElsewhere = (event: Event) => event.target !== button.current && cancel();
    latest.current.onRecordStart();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', cancel);
    window.addEventListener('pointerdown', cancelElsewhere);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('pointerdown', cancelElsewhere);
      latest.current.onRecordEnd();
    };
  }, [recording]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className="shortcut-key"
        aria-label={t('settings.shortcutField', { name })}
        aria-pressed={recording}
        onClick={() => setRecording(!recording)}
      >
        {recording
          ? t('settings.recording')
          : shortcut
            ? label(shortcut, platform)
            : t('settings.unbound')}
      </button>
      <button
        type="button"
        className="ghost"
        aria-label={t('settings.clearShortcut', { name })}
        disabled={!shortcut}
        onClick={() => {
          setRecording(false);
          onChange(null);
        }}
      >
        {t('settings.clear')}
      </button>
    </>
  );
}
