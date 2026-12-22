import { useImperativeHandle, useRef } from 'react';
import type { PlayerProps } from './player.ts';

/** The browser's own player, fed by the local service. */
export function RelayPlayer({ src, ref, onTimeChange, onUnavailable }: PlayerProps & { src: string }) {
  const video = useRef<HTMLVideoElement>(null);
  useImperativeHandle(ref, () => ({
    currentTime: () => video.current?.currentTime ?? 0,
    seek(seconds) {
      if (video.current) video.current.currentTime = seconds;
    },
    // NaN before the file is read, Infinity for one with no end.
    duration: () => (Number.isFinite(video.current?.duration) ? video.current!.duration : 0),
  }));
  return (
    <video
      ref={video}
      src={src}
      controls
      playsInline
      preload="metadata"
      aria-label="影片預覽"
      className="aspect-video w-full bg-black"
      onLoadedMetadata={(event) => onTimeChange(event.currentTarget.currentTime)}
      onTimeUpdate={(event) => onTimeChange(event.currentTarget.currentTime)}
      onError={onUnavailable}
    />
  );
}
