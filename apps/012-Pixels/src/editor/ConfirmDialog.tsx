import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useT } from '../i18n';

interface Props {
  message: string;
  /** The label of the button that goes ahead. */
  action: string;
  onConfirm(): void;
  onCancel(): void;
  /** A third way, after the two, such as saving first; it becomes the main button. */
  also?: { label: string; onClick(): void };
  /** Shown under the message, such as why the last try failed. */
  problem?: string | null;
  /** While something runs, nothing is pressed again. */
  busy?: boolean;
}

/**
 * Asks before something is lost. `Esc` cancels, and cancelling is what has the focus;
 * the left and right arrow keys move it between the two buttons, Enter presses it.
 */
export function ConfirmDialog({ message, action, onConfirm, onCancel, also, problem, busy }: Props) {
  const t = useT();
  const cancel = useRef<HTMLButtonElement>(null);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => cancel.current?.focus(), []);

  /** Moves the focus `by` buttons along the row, stopping at its ends. */
  function step(by: number) {
    const buttons = [...(row.current?.querySelectorAll('button') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[Math.min(buttons.length - 1, Math.max(0, at + by))]?.focus();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') onCancel();
    else if (event.key === 'ArrowRight') step(1);
    else if (event.key === 'ArrowLeft') step(-1);
    else return;
    event.preventDefault();
  }

  return (
    <div className="backdrop" onKeyDown={onKeyDown}>
      <div role="alertdialog" aria-modal="true" aria-label={message}>
        <p>{message}</p>
        {problem && <p role="alert">{problem}</p>}
        <div className="toolbar" ref={row}>
          <button ref={cancel} onClick={onCancel} disabled={busy}>
            {t('confirm.cancel')}
          </button>
          <button className={also ? undefined : 'primary'} onClick={onConfirm} disabled={busy}>
            {action}
          </button>
          {also && (
            <button className="primary" onClick={also.onClick} disabled={busy}>
              {also.label}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
