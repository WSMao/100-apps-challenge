import { useEffect, useRef, useState } from 'react';
import type { VideoInfo } from '../shared/api.ts';
import { typedSegmentList, type Segment } from '../shared/clip.ts';
import { ClipFields, emptyDraft } from './ClipFields.tsx';
import { ClipOptions, type ClipChoices } from './ClipOptions.tsx';
import { ClipSection } from './ClipSection.tsx';
import { formatDuration, formatTime } from './formatDuration.ts';
import type { PlayerHandle } from './preview/player.ts';
import { Preview } from './preview/Preview.tsx';
import { Timeline } from './Timeline.tsx';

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
  const typed = typedSegmentList(drafts, video.durationSeconds);

  useEffect(() => {
    onClipChange({ segments: typedSegmentList(drafts, video.durationSeconds).segments ?? null, choices });
  }, [drafts, choices, video.durationSeconds, onClipChange]);

  const [time, setTime] = useState(0);
  const [playerLength, setPlayerLength] = useState(0);
  // The site does not always say how long the video is; then the player's word is taken.
  const length = video.durationSeconds ?? playerLength;

  function follow(seconds: number) {
    setTime(seconds);
    setPlayerLength(player.current?.duration() ?? 0);
  }

  function mark(edge: 'start' | 'end') {
    const time = formatTime(player.current?.currentTime() ?? 0);
    setDrafts((drafts) => {
      const target = drafts.find((draft) => draft.id === activeId) ?? drafts.at(-1)!;
      return drafts.map((draft) => (draft === target ? { ...draft, [edge]: time } : draft));
    });
  }

  const segments = typed.segments ?? null;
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
              <ClipFields drafts={drafts} onChange={setDrafts} activeId={activeId} onActivate={setActiveId} typed={typed} />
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
