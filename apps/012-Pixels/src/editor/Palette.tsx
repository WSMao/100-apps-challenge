import { useEffect, useState } from 'react';
import { useT, type Message } from '../i18n';
import type { PixelsApi } from '../ipc/pixels';
import { colorFormats } from '../tools/color';
import { Icon } from '../ui/icons';
import '../settings/settings.css';

interface Props {
  api: PixelsApi;
  colors: string[];
  onDelete(color: string): void;
  onClose(): void;
}

/** The picked colors, each to be copied in any format or thrown away. */
export function Palette({ api, colors, onDelete, onClose }: Props) {
  const t = useT();
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<Message | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  async function copy(value: string) {
    setCopied(null);
    setError(null);
    try {
      await api.copyText(value);
      setCopied(value);
    } catch (reason) {
      setError(['palette.copyFailed', { reason }]);
    }
  }

  return (
    <div className="settings-backdrop">
      <div className="settings" role="dialog" aria-modal="true" aria-label={t('palette.title')}>
        <header>
          <h2>{t('palette.title')}</h2>
          <span className="row-actions">
            <button
              type="button"
              onClick={() => {
                onClose();
                void api.startColorPicker();
              }}
            >
              <Icon name="picker" />
              {t('action.colorPicker')}
            </button>
            <button type="button" className="primary" onClick={onClose}>
              {t('palette.done')}
            </button>
          </span>
        </header>
        {copied && <p role="status">{t('palette.copied', { value: copied })}</p>}
        {error && <p role="alert">{t(...error)}</p>}
        {colors.length === 0 && <p>{t('palette.empty')}</p>}
        <ul className="palette">
          {colors.map((color) => (
            <li key={color}>
              <span className="chip" style={{ background: color }} />
              {Object.entries(colorFormats(color)).map(([format, value]) => (
                <button key={format} type="button" aria-label={t('palette.copy', { value })} onClick={() => void copy(value)}>
                  {value}
                </button>
              ))}
              <button type="button" className="ghost" aria-label={t('palette.delete', { color })} onClick={() => onDelete(color)}>
                {t('palette.deleteButton')}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
