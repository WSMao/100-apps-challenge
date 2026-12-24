import { useEffect, useRef, useState } from 'react';
import { affixProblem, maxAffixLength, maxTitleLength, plainFileName, styledName, type FileNameStyle } from '../shared/fileName.ts';
import { fetchSettings, saveSettings } from './api.ts';
import { ErrorAlert } from './ErrorAlert.tsx';

const fields = {
  prefix: { name: '檔名前綴', placeholder: '前綴', maxLength: maxAffixLength, grow: 'flex-[1_1_4.5rem]' },
  title: { name: '檔名標題', placeholder: '影片標題', maxLength: maxTitleLength, grow: 'flex-[2_1_6rem]' },
  suffix: { name: '檔名後綴', placeholder: '後綴', maxLength: maxAffixLength, grow: 'flex-[1_1_4.5rem]' },
};
type Field = keyof typeof fields;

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
    const problems = (Object.keys(fields) as Field[]).flatMap((key) => {
      const problem = affixProblem(next[key], fields[key].maxLength);
      return problem ? [`${fields[key].name}${problem}`] : [];
    });
    setProblem(problems[0] ?? null);
    if (problems.length > 0) return;
    saving.current = saving.current
      .then(() => saveSettings({ fileName: next }))
      .catch((error: Error) => setProblem(error.message));
  }

  const field = (key: Field) =>
    style && (
      <input
        type="text"
        aria-label={fields[key].name}
        placeholder={fields[key].placeholder}
        maxLength={fields[key].maxLength}
        value={style[key]}
        onChange={(event) => change({ ...style, [key]: event.target.value })}
        className={`h-11 min-w-0 ${fields[key].grow} rounded-[9px] border border-line bg-ground px-2.5 text-center text-ink`}
      />
    );

  /** A part that is there or not: a click puts it into the name, another takes it out. */
  const part = (key: 'date' | 'number', { name, label, text }: { name: string; label: string; text: string }) =>
    style && (
      <button
        type="button"
        aria-label={name}
        aria-pressed={style[key]}
        title={style[key] ? `拿掉${label}` : name}
        onClick={() => {
          // Turned on, the service begins again as well.
          if (key === 'number' && !style.number) setNextNumber(1);
          change({ ...style, [key]: !style[key] });
        }}
        className={`h-11 shrink-0 rounded-[9px] border px-2.5 whitespace-nowrap ${
          style[key] ? 'border-accent bg-ground text-ink' : 'border-dashed border-idle text-muted hover:text-ink'
        }`}
      >
        {style[key] ? (
          <>
            {text}
            <span className="ml-1.5 text-muted">×</span>
          </>
        ) : (
          `＋ ${label}`
        )}
      </button>
    );

  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 font-semibold">儲存的檔名</legend>
      {style && (
        <>
          {/* The parts of the name, in their order. */}
          <div className="flex flex-wrap items-center gap-1.5">
            {part('date', {
              name: '檔名開頭加上下載日期',
              label: '日期',
              text: styledName('', { ...plainFileName, date: true }, new Date(), 1).trim(),
            })}
            {field('prefix')}
            {field('title')}
            {field('suffix')}
            {part('number', { name: '自動增量編號', label: '編號', text: String(nextNumber) })}
          </div>
          {!problem && (
            <p className="break-all text-muted">
              會存成 <span className="ml-2 text-ink">{styledName('影片標題', style, new Date(), nextNumber)}.mp4</span>
            </p>
          )}
        </>
      )}
      {problem && <ErrorAlert>{problem}</ErrorAlert>}
    </fieldset>
  );
}
