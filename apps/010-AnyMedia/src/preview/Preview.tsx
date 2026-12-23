import { useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import type { VideoInfo } from '../../shared/api.ts';
import { formatDuration } from '../formatDuration.ts';
import type { PlayerHandle } from './player.ts';
import { RelayPlayer } from './RelayPlayer.tsx';
import { YouTubePlayer } from './YouTubePlayer.tsx';

const stepSeconds = 5;

interface PreviewProps {
  video: VideoInfo;
  ref?: Ref<PlayerHandle>;
  /** Called as the video plays or is sought. */
  onTimeChange?(seconds: number): void;
  /** What goes below, told whether there is something playing to control. */
  children(playing: boolean): ReactNode;
}

/** Plays a looked-up video: YouTube's own player where allowed, else the relayed file. */
export function Preview({ video, ref, onTimeChange, children }: PreviewProps) {
  const { youtubeId, relayPath } = video.preview;
  const [embedFailed, setEmbedFailed] = useState(false);
  const [fileFailed, setFileFailed] = useState(false);
  const [time, setTime] = useState(0);
  const player = useRef<PlayerHandle>(null);
  const handle: PlayerHandle = {
    currentTime: () => player.current?.currentTime() ?? 0,
    seek: (seconds) => player.current?.seek(Math.max(0, seconds)),
    duration: () => player.current?.duration() ?? 0,
  };
  useImperativeHandle(ref, () => handle);

  function report(seconds: number) {
    setTime(seconds);
    onTimeChange?.(seconds);
  }

  const embedded = youtubeId !== null && !embedFailed;
  const playing = embedded || (relayPath !== null && !fileFailed);
  return (
    <>
      {playing ? (
        <div>
          {embedded ? (
            <YouTubePlayer
              ref={player}
              videoId={youtubeId}
              onTimeChange={report}
              onUnavailable={() => {
                setEmbedFailed(true);
                report(0);
              }}
            />
          ) : (
            <RelayPlayer ref={player} src={relayPath!} onTimeChange={report} onUnavailable={() => setFileFailed(true)} />
          )}
          <div className="flex items-center gap-2 px-4 pt-3 text-sm">
            <button type="button" onClick={() => handle.seek(handle.currentTime() - stepSeconds)} className="rounded-md bg-slate-800 px-2 py-1">
              後退 {stepSeconds} 秒
            </button>
            <button type="button" onClick={() => handle.seek(handle.currentTime() + stepSeconds)} className="rounded-md bg-slate-800 px-2 py-1">
              前進 {stepSeconds} 秒
            </button>
            <span className="ml-auto tabular-nums text-slate-300">目前時間 {formatDuration(Math.floor(time))}</span>
          </div>
        </div>
      ) : (
        <div>
          {video.thumbnailUrl && (
            <img src={video.thumbnailUrl} alt={video.title} referrerPolicy="no-referrer" className="w-full object-cover" />
          )}
          <p className="px-4 pt-3 text-sm text-slate-400">這支影片無法在工具內預覽。</p>
        </div>
      )}
      {children(playing)}
    </>
  );
}
