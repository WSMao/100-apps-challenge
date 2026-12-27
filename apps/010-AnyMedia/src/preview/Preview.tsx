import { useState, type Ref } from 'react';
import type { VideoInfo } from '../../shared/api.ts';
import { icons } from '../icons.tsx';
import type { PlayerHandle } from './player.ts';
import { PlayerPair } from './PlayerPair.tsx';
import { RelayPlayer } from './RelayPlayer.tsx';
import { YouTubePlayer } from './YouTubePlayer.tsx';

interface PreviewProps {
  video: VideoInfo;
  ref: Ref<PlayerHandle>;
  playing: boolean;
  /** Playing skips over what was cut away. */
  skips: boolean;
  onToggle(): void;
  onReady(): void;
  onPlayChange(): void;
}

/** Plays a looked-up video: YouTube's own player where allowed, else the relayed file, else its thumbnail. */
export function Preview({ video, ref, playing, skips, onToggle, onReady, onPlayChange }: PreviewProps) {
  const { youtubeId, relayPath } = video.preview;
  const [embedFailed, setEmbedFailed] = useState(false);
  const [fileFailed, setFileFailed] = useState(false);
  // As large as leaves room for the timeline.
  const frame = 'relative aspect-video max-h-[max(14rem,calc(100vh-24rem))] w-full overflow-hidden rounded-[14px] bg-black';

  if (youtubeId !== null && !embedFailed) {
    // It brings a play button of its own, and its terms ask that nothing covers it.
    return (
      <div className={frame}>
        <PlayerPair ref={ref} pair={skips} onReady={onReady} onPlayChange={onPlayChange} onUnavailable={() => setEmbedFailed(true)}>
          {({ inFront: _, ...props }) => <YouTubePlayer videoId={youtubeId} {...props} />}
        </PlayerPair>
      </div>
    );
  }
  if (relayPath !== null && !fileFailed) {
    return (
      <div className={`group ${frame}`}>
        <PlayerPair ref={ref} pair={skips} onReady={onReady} onPlayChange={onPlayChange} onUnavailable={() => setFileFailed(true)}>
          {(props) => <RelayPlayer src={relayPath} {...props} />}
        </PlayerPair>
        <button
          type="button"
          aria-label={playing ? '暫停' : '播放'}
          onClick={onToggle}
          className="absolute inset-0 z-2 flex cursor-pointer items-center justify-center"
        >
          <span
            className={`flex size-17 items-center justify-center rounded-full bg-ground/80 text-white ${playing ? 'opacity-0 transition-opacity group-hover:opacity-100' : ''}`}
          >
            {playing ? icons.pause : icons.play}
          </span>
        </button>
      </div>
    );
  }
  return (
    <div className={`${frame} flex items-center justify-center`}>
      {video.thumbnailUrl && (
        <img src={video.thumbnailUrl} alt={video.title} referrerPolicy="no-referrer" className="absolute inset-0 size-full object-contain opacity-50" />
      )}
      <p className="relative rounded-lg bg-ground/85 px-4 py-2">這支影片無法在工具內預覽。</p>
    </div>
  );
}
