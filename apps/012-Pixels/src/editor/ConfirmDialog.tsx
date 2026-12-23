import { useEffect, useRef } from 'react';

interface Props {
  message: string;
  /** The label of the button that goes ahead. */
  action: string;
  onConfirm(): void;
  onCancel(): void;
}

/** Asks before something is lost. `Esc` cancels, and cancelling is what has the focus. */
export function ConfirmDialog({ message, action, onConfirm, onCancel }: Props) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);

  return (
    <div className="backdrop" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div role="alertdialog" aria-modal="true" aria-label={message}>
        <p>{message}</p>
        <div className="toolbar">
          <button ref={cancel} onClick={onCancel}>
            取消
          </button>
          <button onClick={onConfirm}>{action}</button>
        </div>
      </div>
    </div>
  );
}
