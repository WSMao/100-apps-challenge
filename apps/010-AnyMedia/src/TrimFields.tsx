import type { ReactNode } from 'react';

/** The seconds to take off each end, as written. */
export interface TrimDraft {
  head: string;
  tail: string;
}

export const noTrim: TrimDraft = { head: '', tail: '' };

const fields = [
  ['head', '去頭'],
  ['tail', '去尾'],
] as const;

interface Props {
  trim: TrimDraft;
  onChange(trim: TrimDraft): void;
  /** Why it cannot be used now, or null. */
  unavailable: string | null;
  problem: string | null;
}

/** Takes seconds off the start and the end, by filling in the one segment that is left. */
export function TrimFields({ trim, onChange, unavailable, problem }: Props): ReactNode {
  return (
    <fieldset disabled={unavailable !== null} className="space-y-1 disabled:opacity-60">
      <legend className="mb-1 text-sm text-slate-400">去頭去尾</legend>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {fields.map(([edge, label]) => (
          <label key={edge} className="flex items-center gap-2">
            {label}
            <input
              type="text"
              inputMode="decimal"
              placeholder="0"
              value={trim[edge]}
              onChange={(event) => onChange({ ...trim, [edge]: event.target.value })}
              className="w-20 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-right tabular-nums"
            />
            秒
          </label>
        ))}
        {unavailable && <p className="text-sm text-slate-400">{unavailable}</p>}
      </div>
      {problem && (
        <p role="alert" className="text-sm text-red-400">
          {problem}
        </p>
      )}
    </fieldset>
  );
}
