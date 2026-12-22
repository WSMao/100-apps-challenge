import type { TypedSegments } from '../shared/clip.ts';

/** The two times as written, so they can be edited freely before they are valid. */
export interface ClipDraft {
  start: string;
  end: string;
}

export const emptyDraft: ClipDraft = { start: '', end: '' };

const fields = [
  ['start', '起點時間'],
  ['end', '終點時間'],
] as const;

export function ClipFields({ draft, onChange, typed }: { draft: ClipDraft; onChange(draft: ClipDraft): void; typed: TypedSegments }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm text-slate-400">剪輯片段（兩格都留空則下載整支影片）</legend>
      <div className="flex flex-wrap gap-2">
        {fields.map(([edge, label]) => (
          <input
            key={edge}
            type="text"
            aria-label={label}
            placeholder={`${label}，如 1:05`}
            value={draft[edge]}
            onChange={(event) => onChange({ ...draft, [edge]: event.target.value })}
            className="w-40 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 tabular-nums"
          />
        ))}
      </div>
      {typed.problem && (
        <p role="alert" className="text-sm text-red-400">
          {typed.problem}
        </p>
      )}
    </fieldset>
  );
}
