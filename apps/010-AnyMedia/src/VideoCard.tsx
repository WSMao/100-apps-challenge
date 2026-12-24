import { useEffect, useRef, useState } from 'react';
import type { VideoInfo } from '../shared/api.ts';
import { trimmed, typedSegmentList, type Segment } from '../shared/clip.ts';
import { ClipFields, emptyDraft, type ClipDraft } from './ClipFields.tsx';
import { ClipOptions, type ClipChoices } from './ClipOptions.tsx';
import { ClipSection } from './ClipSection.tsx';
import { formatDuration, formatTime } from './formatDuration.ts';
import type { PlayerHandle } from './preview/player.ts';
import { Preview } from './preview/Preview.tsx';
import { Timeline } from './Timeline.tsx';
import { noTrim, TrimFields, type TrimDraft } from './TrimFields.tsx';

/** Which parts of the video to download, and how. */
export interface Clip {
  /** Empty for the whole video. Null while the times cannot be downloaded. */
  segments: Segment[] | null;
  choices: ClipChoices;
}

export const wholeVideo: Clip = { segments: [], choices: { output: 'merged', cutMode: 'precise' } };

export function VideoCard({ video, onClipChange }: { video: VideoInfo; onClipChange(clip: Clip): void }) {
  const player = useRef<PlayerHandle>(null);
  const [drafts, setDrafts] = useState(() => [emptyDraft(1)]);
  const [activeId, setActiveId] = useState(1);
  const [choices, setChoices] = useState(wholeVideo.choices);
  const [trim, setTrim] = useState(noTrim);
  const [trimProblem, setTrimProblem] = useState<string | null>(null);
  const typed = typedSegmentList(drafts, video.durationSeconds);

  useEffect(() => {
    const { segments = null } = typedSegmentList(drafts, video.durationSeconds);
    onClipChange({ segments: trimProblem ? null : segments, choices });
  }, [drafts, choices, trimProblem, video.durationSeconds, onClipChange]);

  const [time, setTime] = useState(0);
  const [playerLength, setPlayerLength] = useState(0);
  // The site does not always say how long the video is; then the player's word is taken.
  const length = video.durationSeconds ?? playerLength;

  function follow(seconds: number) {
    setTime(seconds);
    setPlayerLength(player.current?.duration() ?? 0);
  }

  /** Fills in the segment that is left, where it can be seen and adjusted. */
  function trimTo(next: TrimDraft) {
    const { segment = null, problem = null } = trimmed(next.head, next.tail, length);
    setTrim(next);
    setTrimProblem(problem);
    setDrafts(([{ id } = emptyDraft(1)]) => [
      segment ? { id, start: formatTime(segment.start), end: formatTime(segment.end) } : emptyDraft(id),
    ]);
  }

  /** Times set by hand no longer say what was taken off. */
  function change(next: ClipDraft[] | ((drafts: ClipDraft[]) => ClipDraft[])) {
    setTrim(noTrim);
    setTrimProblem(null);
    setDrafts(next);
  }

  function mark(edge: 'start' | 'end') {
    const time = formatTime(player.current?.currentTime() ?? 0);
    change((drafts) => {
      const target = drafts.find((draft) => draft.id === activeId) ?? drafts.at(-1)!;
      return drafts.map((draft) => (draft === target ? { ...draft, [edge]: time } : draft));
    });
  }

  const segments = trimProblem ? null : (typed.segments ?? null);
  const summary = segments === null ? '片段時間有誤' : segments.length > 0 ? `已設定 ${segments.length} 段` : null;

  return (
    <article className="overflow-hidden rounded-xl border border-slate-700 bg-slate-900">
      <Preview video={video} ref={player} onTimeChange={follow}>
        {(playing) => (
          <div className="space-y-3 p-4">
            <h2 className="text-lg font-semibold">{video.title}</h2>
            <p className="text-sm text-slate-400">
              長度 <span>{video.durationSeconds === null ? '未知' : formatDuration(video.durationSeconds)}</span>
            </p>
            <ClipSection summary={summary}>
              {playing && length > 0 && (
                <Timeline
                  length={length}
                  currentTime={time}
                  drafts={drafts}
                  activeId={activeId}
                  onSeek={(seconds) => player.current?.seek(seconds)}
                />
              )}
              {playing && (
                <div className="flex gap-2 text-sm">
                  <button type="button" onClick={() => mark('start')} className="rounded-md bg-slate-800 px-2 py-1">
                    設為起點
                  </button>
                  <button type="button" onClick={() => mark('end')} className="rounded-md bg-slate-800 px-2 py-1">
                    設為終點
                  </button>
                </div>
              )}
              <TrimFields
                trim={trim}
                onChange={trimTo}
                problem={trimProblem}
                unavailable={length === 0 ? '不知道影片長度，無法使用。' : drafts.length > 1 ? '設定多個片段時無法使用。' : null}
              />
              <ClipFields drafts={drafts} onChange={change} activeId={activeId} onActivate={setActiveId} typed={typed} />
              {segments?.length !== 0 && (
                <ClipOptions choices={choices} onChange={setChoices} several={segments !== null && segments.length > 1} />
              )}
            </ClipSection>
          </div>
        )}
      </Preview>
    </article>
  );
}
