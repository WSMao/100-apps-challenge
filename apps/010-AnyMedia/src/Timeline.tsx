import type { KeyboardEvent, MouseEvent } from 'react';
import { parseTime } from '../shared/clip.ts';
import type { ClipDraft } from './ClipFields.tsx';
import { formatDuration, formatTime } from './formatDuration.ts';

const stepSeconds = 1;

interface Props {
  /** Length of the video in seconds. */
  length: number;
  currentTime: number;
  drafts: ClipDraft[];
  activeId: number;
  onSeek(seconds: number): void;
}

/** What a row has so far: the whole segment, or the one time already written. */
function markOf({ start, end }: ClipDraft, length: number) {
  const from = parseTime(start);
  const to = parseTime(end);
  if (from !== null && to !== null) {
    if (to <= from || from >= length) return null;
    return { from, to: Math.min(to, length), name: `${formatTime(from)}–${formatTime(to)}` };
  }
  const only = from ?? to;
  if (only === null || only > length) return null;
  return { from: only, to: only, name: `${from === null ? '終點' : '起點'} ${formatTime(only)}` };
}

/** The whole video as one bar: the segments where they fall, the playhead, and a click to seek. */
export function Timeline({ length, currentTime, drafts, activeId, onSeek }: Props) {
  const percent = (seconds: number) => `${(Math.min(seconds, length) / length) * 100}%`;

  function seekToPointer({ clientX, currentTarget }: MouseEvent) {
    const { left, width } = currentTarget.getBoundingClientRect();
    onSeek(Math.min(Math.max((clientX - left) / width, 0), 1) * length);
  }

  function seekByKey(event: KeyboardEvent) {
    const to = {
      ArrowLeft: currentTime - stepSeconds,
      ArrowRight: currentTime + stepSeconds,
      Home: 0,
      End: length,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onSeek(Math.min(Math.max(to, 0), length));
  }

  return (
    <div className="px-4 pt-3">
      <div className="relative h-9 rounded-md bg-slate-800">
        <ul aria-label="時間軸上的片段">
          {drafts.map((draft, index) => {
            const mark = markOf(draft, length);
            if (!mark) return null;
            return (
              <li
                key={draft.id}
                aria-label={`片段 ${index + 1}：${mark.name}`}
                style={{ left: percent(mark.from), width: percent(mark.to - mark.from) }}
                className={`absolute inset-y-1 min-w-0.5 overflow-hidden rounded-sm border text-center text-xs leading-6 ${
                  draft.id === activeId ? 'border-sky-300 bg-sky-600/80' : 'border-slate-400 bg-slate-600/80'
                }`}
              >
                {mark.to > mark.from && index + 1}
              </li>
            );
          })}
        </ul>
        <div
          data-testid="playhead"
          style={{ left: percent(currentTime) }}
          className="absolute -inset-y-1 w-0.5 bg-amber-400"
        />
        <div
          role="slider"
          tabIndex={0}
          aria-label="時間軸"
          aria-valuemin={0}
          aria-valuemax={Math.round(length)}
          aria-valuenow={Math.round(currentTime)}
          aria-valuetext={formatDuration(Math.floor(currentTime))}
          onClick={seekToPointer}
          onKeyDown={seekByKey}
          className="absolute inset-0 cursor-pointer rounded-md"
        />
      </div>
      <div className="flex justify-between pt-1 text-xs text-slate-400 tabular-nums">
        <span>0:00</span>
        <span>{formatDuration(length)}</span>
      </div>
    </div>
  );
}
