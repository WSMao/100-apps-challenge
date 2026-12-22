import type { TypedList } from '../shared/clip.ts';

/** The two times of one segment as written, so they can be edited freely before they are valid. */
export interface ClipDraft {
  /** Keeps a row the same row when the list is reordered. */
  id: number;
  start: string;
  end: string;
}

export const emptyDraft = (id: number): ClipDraft => ({ id, start: '', end: '' });

const fields = [
  ['start', '起點時間'],
  ['end', '終點時間'],
] as const;

const button = 'rounded-md bg-slate-800 px-2 py-1 text-sm disabled:opacity-40';

interface Props {
  drafts: ClipDraft[];
  onChange(drafts: ClipDraft[]): void;
  /** The row the player's marks go to. */
  activeId: number;
  onActivate(id: number): void;
  typed: TypedList;
}

export function ClipFields({ drafts, onChange, activeId, onActivate, typed }: Props) {
  function move(from: number, to: number) {
    const next = [...drafts];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  }

  function add() {
    const id = Math.max(...drafts.map((draft) => draft.id)) + 1;
    onChange([...drafts, emptyDraft(id)]);
    onActivate(id);
  }

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm text-slate-400">剪輯片段（全部留空則下載整支影片）</legend>
      {drafts.map((draft, index) => (
        <div
          key={draft.id}
          role="group"
          aria-label={`片段 ${index + 1}`}
          onFocus={() => onActivate(draft.id)}
          className="space-y-1"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`w-6 text-sm tabular-nums ${drafts.length > 1 && draft.id === activeId ? 'font-bold text-sky-400' : 'text-slate-400'}`}
            >
              {index + 1}
            </span>
            {fields.map(([edge, label]) => (
              <input
                key={edge}
                type="text"
                aria-label={label}
                placeholder={`${label}，如 1:05`}
                value={draft[edge]}
                onChange={(event) =>
                  onChange(drafts.map((other) => (other.id === draft.id ? { ...other, [edge]: event.target.value } : other)))
                }
                className="w-36 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 tabular-nums"
              />
            ))}
            <button type="button" onClick={() => move(index, index - 1)} disabled={index === 0} className={button}>
              上移
            </button>
            <button type="button" onClick={() => move(index, index + 1)} disabled={index === drafts.length - 1} className={button}>
              下移
            </button>
            <button
              type="button"
              onClick={() => onChange(drafts.filter((other) => other.id !== draft.id))}
              disabled={drafts.length === 1}
              className={button}
            >
              刪除
            </button>
          </div>
          {typed.problems?.[index] && (
            <p role="alert" className="text-sm text-red-400">
              {typed.problems[index]}
            </p>
          )}
        </div>
      ))}
      <button type="button" onClick={add} className={button}>
        新增片段
      </button>
    </fieldset>
  );
}
