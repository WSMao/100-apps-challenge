import { useEffect, useRef, useState } from 'react';
import { affixProblem, maxAffixLength, styledName, type FileNameStyle } from '../shared/fileName.ts';
import { fetchSettings, saveSettings } from './api.ts';
import { ErrorAlert } from './ErrorAlert.tsx';

const affixNames = { prefix: '檔名前綴', suffix: '檔名後綴' };

/** How saved files are named. Each change is saved as it is made. */
export function FileNameSettings() {
  const [style, setStyle] = useState<FileNameStyle | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // One after another, so the last thing typed is the last thing saved.
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    fetchSettings().then(
      ({ fileName }) => setStyle(fileName),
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

  const affixField = (key: 'prefix' | 'suffix') =>
    style && (
      <label className="min-w-0 flex-1 text-slate-400">
        {affixNames[key]}
        <input
          type="text"
          maxLength={maxAffixLength}
          value={style[key]}
          onChange={(event) => change({ ...style, [key]: event.target.value })}
          className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-base text-slate-100"
        />
      </label>
    );

  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 font-semibold">儲存的檔名</legend>
      {style && (
        <>
          <div className="flex items-end gap-2">
            {affixField('prefix')}
            <span className="shrink-0 py-2 text-base">影片標題</span>
            {affixField('suffix')}
          </div>
          <label className="flex w-fit items-center gap-2">
            <input type="checkbox" checked={style.date} onChange={(event) => change({ ...style, date: event.target.checked })} />
            檔名開頭加上下載日期
          </label>
          {!problem && (
            <p className="break-all text-slate-400">
              範例：<span className="text-slate-100">{styledName('影片標題', style, new Date())}.mp4</span>
            </p>
          )}
          <p className="text-slate-400">變更會自動儲存，從下一個開始的下載起生效。</p>
        </>
      )}
      {problem && <ErrorAlert>{problem}</ErrorAlert>}
    </fieldset>
  );
}
