import { useEffect, useState } from 'react';
import type { PixelsApi } from '../ipc/pixels';
import { colorFormats } from '../tools/color';
import '../settings/settings.css';

interface Props {
  api: PixelsApi;
  colors: string[];
  onDelete(color: string): void;
  onClose(): void;
}

/** The picked colors, each to be copied in any format or thrown away. */
export function Palette({ api, colors, onDelete, onClose }: Props) {
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      setError(`無法複製：${reason}`);
    }
  }

  return (
    <div className="settings-backdrop">
      <div className="settings" role="dialog" aria-modal="true" aria-label="調色盤">
        <header>
          <h2>調色盤</h2>
          <button type="button" onClick={onClose}>
            完成
          </button>
        </header>
        {copied && <p role="status">已複製 {copied}</p>}
        {error && <p role="alert">{error}</p>}
        {colors.length === 0 && <p>尚無顏色，請用取色器取色。</p>}
        <ul className="palette">
          {colors.map((color) => (
            <li key={color}>
              <span className="chip" style={{ background: color }} />
              {Object.entries(colorFormats(color)).map(([format, value]) => (
                <button key={format} type="button" aria-label={`複製 ${value}`} onClick={() => void copy(value)}>
                  {value}
                </button>
              ))}
              <button type="button" aria-label={`刪除 ${color}`} onClick={() => onDelete(color)}>
                刪除
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
