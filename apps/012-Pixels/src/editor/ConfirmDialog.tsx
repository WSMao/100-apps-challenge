import { useEffect, useRef } from 'react';
import { useT } from '../i18n';

interface Props {
  message: string;
  /** The label of the button that goes ahead. */
  action: string;
  onConfirm(): void;
  onCancel(): void;
}

/** Asks before something is lost. `Esc` cancels, and cancelling is what has the focus. */
export function ConfirmDialog({ message, action, onConfirm, onCancel }: Props) {
  const t = useT();
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);

  return (
    <div className="backdrop" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div role="alertdialog" aria-modal="true" aria-label={message}>
        <p>{message}</p>
        <div className="toolbar">
          <button ref={cancel} onClick={onCancel}>
            {t('confirm.cancel')}
          </button>
          <button className="primary" onClick={onConfirm}>{action}</button>
        </div>
      </div>
    </div>
  );
}
