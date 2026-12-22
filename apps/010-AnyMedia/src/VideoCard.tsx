import { useRef, useState } from 'react';
import type { VideoInfo } from '../shared/api.ts';
import { typedSegmentList } from '../shared/clip.ts';
import { ClipFields, emptyDraft } from './ClipFields.tsx';
import { DownloadPanel } from './DownloadPanel.tsx';
import { formatDuration, formatTime } from './formatDuration.ts';
import type { PlayerHandle } from './preview/player.ts';
import { Preview } from './preview/Preview.tsx';
import { Timeline } from './Timeline.tsx';

export function VideoCard({ video }: { video: VideoInfo }) {
  const player = useRef<PlayerHandle>(null);
  const [drafts, setDrafts] = useState(() => [emptyDraft(1)]);
  const [activeId, setActiveId] = useState(1);
  const typed = typedSegmentList(drafts, video.durationSeconds);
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

  return (
    <article className="overflow-hidden rounded-xl border border-slate-700 bg-slate-900">
      <Preview video={video} ref={player} onTimeChange={follow}>
        {length > 0 && (
          <Timeline
            length={length}
            currentTime={time}
            drafts={drafts}
            activeId={activeId}
            onSeek={(seconds) => player.current?.seek(seconds)}
          />
        )}
        <div className="flex gap-2 px-4 pt-2 text-sm">
          <button type="button" onClick={() => mark('start')} className="rounded-md bg-slate-800 px-2 py-1">
            設為起點
          </button>
          <button type="button" onClick={() => mark('end')} className="rounded-md bg-slate-800 px-2 py-1">
            設為終點
          </button>
        </div>
      </Preview>
      <div className="space-y-3 p-4">
        <h2 className="text-lg font-semibold">{video.title}</h2>
        <p className="text-sm text-slate-400">
          長度 <span>{video.durationSeconds === null ? '未知' : formatDuration(video.durationSeconds)}</span>
        </p>
        <div>
          <h3 className="mb-2 text-sm text-slate-400">可用畫質</h3>
          {video.qualities.length === 0 ? (
            <p className="text-sm">網站未提供畫質資訊，只有預設畫質。</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {video.qualities.map(({ height }) => (
                <li key={height} className="rounded-md bg-slate-800 px-2 py-1 text-sm">
                  {height}p
                </li>
              ))}
            </ul>
          )}
        </div>
        <ClipFields drafts={drafts} onChange={setDrafts} activeId={activeId} onActivate={setActiveId} typed={typed} />
        <DownloadPanel video={video} segments={typed.segments ?? null} />
      </div>
    </article>
  );
}
