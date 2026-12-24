import { useEffect, useRef, useState } from 'react';
import { affixProblem, maxAffixLength, styledName, type FileNameStyle } from '../shared/fileName.ts';
import { fetchSettings, saveSettings } from './api.ts';
import { ErrorAlert } from './ErrorAlert.tsx';

const affixNames = { prefix: '檔名前綴', suffix: '檔名後綴' };

/** How saved files are named. Each change is saved as it is made. */
export function FileNameSettings() {
  const [style, setStyle] = useState<FileNameStyle | null>(null);
  const [nextNumber, setNextNumber] = useState(1);
  const [problem, setProblem] = useState<string | null>(null);
  // One after another, so the last thing typed is the last thing saved.
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    fetchSettings().then(
      ({ fileName, nextNumber }) => {
        setStyle(fileName);
        setNextNumber(nextNumber);
      },
      (error: Error) => setProblem(error.message),
    );
  }, []);

  function change(next: FileNameStyle) {
    setStyle(next);
    const wrong = (['prefix', 'suffix'] as const).find((key) => affixProblem(next[key]));
    setProblem(wrong ? `${affixNames[wrong]}${affixProblem(next[wrong])}` : null);
    if (wrong) return;
    saving.current = saving.current
      .then(() => saveSettings({ fileName: next }))
      .catch((error: Error) => setProblem(error.message));
  }

  const affixField = (key: 'prefix' | 'suffix', placeholder: string) =>
    style && (
      <input
        type="text"
        aria-label={affixNames[key]}
        placeholder={placeholder}
        maxLength={maxAffixLength}
        value={style[key]}
        onChange={(event) => change({ ...style, [key]: event.target.value })}
        // Against the title from both sides, so that what is typed reads on into it.
        className={`h-full min-w-0 flex-1 rounded-md bg-transparent px-1.5 text-ink ${key === 'prefix' ? 'text-right' : ''}`}
      />
    );

  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 font-semibold">儲存的檔名</legend>
      {style && (
        <>
          {/* One name in one box: the parts to fill in on either side of the one that is given. */}
          <div className="flex h-12 items-center rounded-[10px] border border-line bg-ground p-1.5 text-base">
            {style.date && <span className="shrink-0 pl-1.5 text-sm text-muted">日期</span>}
            {affixField('prefix', '前綴')}
            <span className="flex h-full shrink-0 items-center rounded-md bg-line px-2.5">影片標題</span>
            {affixField('suffix', '後綴')}
            {style.number && <span className="shrink-0 pr-1.5 text-sm text-muted">編號</span>}
            <span className="shrink-0 pr-1.5 text-sm text-muted">.mp4</span>
          </div>
          <label className="flex w-fit items-center gap-2">
            <input type="checkbox" checked={style.date} onChange={(event) => change({ ...style, date: event.target.checked })} />
            檔名開頭加上下載日期
          </label>
          <label className="flex w-fit items-center gap-2">
            <input
              type="checkbox"
              checked={style.number}
              onChange={(event) => {
                // Turned on, the service begins again as well.
                if (event.target.checked) setNextNumber(1);
                change({ ...style, number: event.target.checked });
              }}
            />
            自動增量編號
          </label>
          {!problem && (
            <p className="break-all text-muted">
              範例：<span className="text-ink">{styledName('影片標題', style, new Date(), nextNumber)}.mp4</span>
            </p>
          )}
        </>
      )}
      {problem && <ErrorAlert>{problem}</ErrorAlert>}
    </fieldset>
  );
}
