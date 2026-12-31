import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';

/** Common sizes, upright, in pixels; paper at 150 DPI. */
export const BOARD_SIZES = [
  { id: 'a4', width: 1240, height: 1754 },
  { id: 'a5', width: 874, height: 1240 },
  { id: 'letter', width: 1275, height: 1650 },
  { id: 'wide', width: 1080, height: 1920 },
  { id: 'standard', width: 1200, height: 1600 },
  { id: 'square', width: 1080, height: 1080 },
] as const;

const MAX_SIDE = 20000;

interface Props {
  width: number;
  height: number;
  onApply(width: number, height: number): void;
  onCancel(): void;
}

/** Sets the board's size in pixels, from a common size or typed in. `Esc` cancels. */
export function BoardSizeDialog({ width, height, onApply, onCancel }: Props) {
  const t = useT();
  const [size, setSize] = useState({ width: String(width), height: String(height) });
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.select(), []);

  const numbers = { width: Number(size.width), height: Number(size.height) };
  const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_SIDE;
  const ok = valid(numbers.width) && valid(numbers.height);
  const landscape = numbers.width > numbers.height;
  const choose = (w: number, h: number) => setSize({ width: String(w), height: String(h) });

  return (
    <div className="backdrop" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={t('board.title')}
        className="board-size"
        onSubmit={(event) => {
          event.preventDefault();
          if (ok) onApply(numbers.width, numbers.height);
        }}
      >
        <h2>{t('board.title')}</h2>
        <div className="board-presets">
          {BOARD_SIZES.map((preset) => {
            // Kept the way round the board is now.
            const [w, h] = landscape ? [preset.height, preset.width] : [preset.width, preset.height];
            return (
              <button key={preset.id} type="button" onClick={() => choose(w, h)}>
                <span>{t(`board.${preset.id}`)}</span>
                <small>
                  {w} × {h}
                </small>
              </button>
            );
          })}
        </div>
        <div className="board-custom">
          <label>
            {t('board.width')}
            <input
              ref={first}
              inputMode="numeric"
              value={size.width}
              onChange={(e) => setSize({ ...size, width: e.target.value.trim() })}
            />
          </label>
          <button
            type="button"
            className="icon-button"
            aria-label={t('board.rotate')}
            title={t('board.rotate')}
            onClick={() => setSize({ width: size.height, height: size.width })}
          >
            ⇄
          </button>
          <label>
            {t('board.height')}
            <input
              inputMode="numeric"
              value={size.height}
              onChange={(e) => setSize({ ...size, height: e.target.value.trim() })}
            />
          </label>
          <span className="hint">px</span>
        </div>
        {!ok && <p role="alert">{t('board.invalid', { max: MAX_SIDE })}</p>}
        <div className="toolbar">
          <button type="button" onClick={onCancel}>
            {t('confirm.cancel')}
          </button>
          <button type="submit" className="primary" disabled={!ok}>
            {t('board.apply')}
          </button>
        </div>
      </form>
    </div>
  );
}
