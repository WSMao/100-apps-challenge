import { useState } from 'react';

interface Props {
  value: string;
  /** Empty when everything was erased. */
  onChange(title: string): void;
}

/** The title, which is also the name of the file. A double click makes it a field. */
export function TitleField({ value, onChange }: Props) {
  const [text, setText] = useState<string | null>(null);
  const look = 'text-2xl leading-snug font-bold break-words';

  if (text === null) {
    return (
      <h1 title="雙擊修改標題" onDoubleClick={() => setText(value)} className={`cursor-text ${look}`}>
        {value}
      </h1>
    );
  }
  return (
    <textarea
      aria-label="影片標題"
      autoFocus
      rows={3}
      maxLength={500}
      value={text}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setText(event.target.value.replace(/\n/g, ' '))}
      onBlur={() => {
        onChange(text.trim());
        setText(null);
      }}
      onKeyDown={(event) => {
        // Enter also picks a word in a Chinese input method.
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === 'Escape') setText(null);
      }}
      className={`block w-full resize-none rounded-[10px] border border-accent bg-surface px-3 py-2 text-ink outline-none ${look}`}
    />
  );
}
