import { useEffect, useEffectEvent, useImperativeHandle, useRef } from 'react';
import type { PlayerProps } from './player.ts';
import { loadYouTubeApi, type YouTubePlayerApi } from './youtubeApi.ts';

// The embedded player raises no time events, so it is asked.
const pollMs = 250;

export function YouTubePlayer({ videoId, ref, onTimeChange, onUnavailable }: PlayerProps & { videoId: string }) {
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<YouTubePlayerApi | null>(null);
  const reportTime = useEffectEvent(onTimeChange);
  const giveUp = useEffectEvent(onUnavailable);

  useImperativeHandle(ref, () => ({
    currentTime: () => player.current?.getCurrentTime() ?? 0,
    seek: (seconds) => player.current?.seekTo(seconds, true),
    duration: () => player.current?.getDuration() ?? 0,
  }));

  useEffect(() => {
    let cancelled = false;
    let created: YouTubePlayerApi | undefined;
    let timer: number | undefined;
    loadYouTubeApi().then(
      (api) => {
        if (cancelled) return;
        // The API replaces the element it is given, so it gets one React does not manage.
        const target = container.current!.appendChild(document.createElement('div'));
        created = new api.Player(target, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: { playsinline: 1, origin: window.location.origin },
          events: {
            // Its methods only exist from here on.
            onReady() {
              player.current = created!;
              timer = window.setInterval(() => reportTime(created!.getCurrentTime()), pollMs);
            },
            onError: () => giveUp(),
          },
        });
      },
      () => cancelled || giveUp(),
    );
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      player.current = null;
      created?.destroy();
    };
  }, [videoId]);

  return <div ref={container} className="aspect-video w-full bg-black" />;
}
