import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useT } from '../i18n';

interface Props {
  message: string;
  /** The label of the button that goes ahead. */
  action: string;
  onConfirm(): void;
  onCancel(): void;
}

/**
 * Asks before something is lost. `Esc` cancels, and cancelling is what has the focus;
 * the left and right arrow keys move it between the two buttons, Enter presses it.
 */
export function ConfirmDialog({ message, action, onConfirm, onCancel }: Props) {
  const t = useT();
  const cancel = useRef<HTMLButtonElement>(null);
  const proceed = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') onCancel();
    else if (event.key === 'ArrowRight') proceed.current?.focus();
    else if (event.key === 'ArrowLeft') cancel.current?.focus();
    else return;
    event.preventDefault();
  }

  return (
    <div className="backdrop" onKeyDown={onKeyDown}>
      <div role="alertdialog" aria-modal="true" aria-label={message}>
        <p>{message}</p>
        <div className="toolbar">
          <button ref={cancel} onClick={onCancel}>
            {t('confirm.cancel')}
          </button>
          <button ref={proceed} className="primary" onClick={onConfirm}>
            {action}
          </button>
        </div>
      </div>
    </div>
  );
}
