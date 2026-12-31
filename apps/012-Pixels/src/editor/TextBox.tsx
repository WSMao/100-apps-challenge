/** The box a text annotation is typed into, laid over the canvas where the text will be. */
import type { Style } from '../annotation/document';
import { useT } from '../i18n';

interface Props {
  value: string;
  style: Style;
  /** The first line's top left corner in the window, and screen pixels per image pixel. */
  left: number;
  top: number;
  scale: number;
  onChange(value: string): void;
  onCommit(): void;
  onCancel(): void;
}

export function TextBox({ value, style, left, top, scale, onChange, onCommit, onCancel }: Props) {
  const t = useT();
  const lines = value.split('\n');
  return (
    <textarea
      className="text-box"
      aria-label={t('editor.textBox')}
      autoFocus
      wrap="off"
      rows={lines.length}
      // Wide enough for full-width characters.
      cols={Math.max(8, ...lines.map((line) => line.length * 2 + 2))}
      value={value}
      style={{ left, top, color: style.color, fontSize: style.fontSize * scale }}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onCommit}
      onKeyDown={(event) => {
        // Keys that belong to an input method: WebKit reports 229 for the confirming Enter.
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === 'Escape') onCancel();
        else if (event.key === 'Enter' && !event.shiftKey) onCommit();
        else return;
        event.preventDefault();
      }}
    />
  );
}
