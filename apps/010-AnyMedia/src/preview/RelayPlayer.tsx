import { useImperativeHandle, useRef } from 'react';
import type { SinglePlayerProps } from './player.ts';

/** The browser's own player, fed by the local service. */
export function RelayPlayer({ src, ref, inFront, onReady, onPlayChange, onUnavailable }: SinglePlayerProps & { src: string }) {
  const video = useRef<HTMLVideoElement>(null);
  /** Asked for while still on the way to another place. */
  const next = useRef<number | null>(null);

  useImperativeHandle(ref, () => ({
    currentTime: () => (video.current && !video.current.seeking ? video.current.currentTime : null),
    seek(seconds) {
      if (!video.current) return;
      if (video.current.seeking) next.current = seconds;
      else video.current.currentTime = seconds;
    },
    // NaN before the file is read, Infinity for one with no end.
    duration: () => (Number.isFinite(video.current?.duration) ? video.current!.duration : 0),
    play(rate) {
      if (!video.current) return;
      video.current.playbackRate = rate;
      video.current.play().catch(() => onPlayChange());
    },
    pause: () => video.current?.pause(),
    isPaused: () => video.current?.paused ?? true,
    hasEnded: () => video.current?.ended ?? false,
    maxRate: 8,
    mute(on) {
      if (video.current) video.current.muted = on;
    },
    waitsAt(seconds) {
      const now = video.current;
      return !!now && now.paused && !now.seeking && now.readyState >= now.HAVE_FUTURE_DATA && Math.abs(now.currentTime - seconds) < 0.1;
    },
  }));

  function arrived() {
    if (next.current === null || !video.current) return;
    video.current.currentTime = next.current;
    next.current = null;
  }

  return (
    <video
      ref={video}
      src={src}
      playsInline
      preload="auto"
      aria-label={inFront ? '影片預覽' : undefined}
      className="size-full bg-black"
      onLoadedMetadata={onReady}
      onSeeked={arrived}
      onPlay={onPlayChange}
      onPause={onPlayChange}
      onError={onUnavailable}
    />
  );
}
