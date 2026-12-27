import { useEffect, useEffectEvent, useImperativeHandle, useRef } from 'react';
import type { SinglePlayerProps } from './player.ts';
import { loadYouTubeApi, playerStates, type YouTubePlayerApi } from './youtubeApi.ts';

/** Each place asked for is a message to YouTube's frame, so not more often than this. */
const seekEveryMs = 120;
/** Its clock lags behind a seek. After this long it is believed whatever it says. */
const arrivesWithinMs = 2000;

export function YouTubePlayer({ videoId, ref, onReady, onPlayChange, onUnavailable }: Omit<SinglePlayerProps, 'inFront'> & { videoId: string }) {
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<YouTubePlayerApi | null>(null);
  const goal = useRef<{ seconds: number; at: number } | null>(null);
  /** Where it was last sent. */
  const place = useRef(0);
  const waiting = useRef<number | undefined>(undefined);
  /** Showing a place before the first play starts the video, which then has to be stopped again. */
  const settling = useRef(false);
  const ready = useEffectEvent(onReady);
  const giveUp = useEffectEvent(onUnavailable);
  const changed = useEffectEvent(() => {
    const now = player.current;
    if (!now) return;
    if (settling.current && now.getPlayerState() === playerStates.playing) {
      settling.current = false;
      now.pauseVideo();
      now.unMute();
      // It has played on a little by now.
      now.seekTo(place.current, true);
      return;
    }
    // Loading and not having started yet are neither playing nor paused.
    const state = now.getPlayerState();
    const settled = state === playerStates.playing || state === playerStates.paused || state === playerStates.ended;
    if (!settling.current && settled) onPlayChange();
  });

  function send() {
    waiting.current = undefined;
    const now = player.current;
    if (!now || !goal.current) return;
    const state = now.getPlayerState();
    if (state === playerStates.unstarted || state === playerStates.cued) {
      settling.current = true;
      now.mute();
    }
    now.seekTo(goal.current.seconds, true);
  }

  useImperativeHandle(ref, () => ({
    currentTime() {
      const time = player.current?.getCurrentTime() ?? null;
      if (!goal.current || time === null) return time;
      if (Math.abs(time - goal.current.seconds) > 1 && Date.now() - goal.current.at < arrivesWithinMs) return null;
      goal.current = null;
      return time;
    },
    seek(seconds) {
      const last = goal.current?.at ?? 0;
      goal.current = { seconds, at: Date.now() };
      place.current = seconds;
      waiting.current ??= window.setTimeout(send, Math.max(0, last + seekEveryMs - Date.now()));
    },
    duration: () => player.current?.getDuration() ?? 0,
    play(rate) {
      if (settling.current) {
        settling.current = false;
        player.current?.unMute();
      }
      player.current?.setPlaybackRate(rate);
      player.current?.playVideo();
    },
    pause: () => player.current?.pauseVideo(),
    isPaused: () => {
      const state = player.current?.getPlayerState();
      return state !== playerStates.playing && state !== playerStates.buffering;
    },
    hasEnded: () => player.current?.getPlayerState() === playerStates.ended,
    maxRate: 2,
    mute: (on) => (on ? player.current?.mute() : player.current?.unMute()),
    waitsAt(seconds) {
      const now = player.current;
      if (!now || settling.current || waiting.current !== undefined) return false;
      return now.getPlayerState() === playerStates.paused && Math.abs(now.getCurrentTime() - seconds) < 0.3;
    },
  }));

  useEffect(() => {
    let cancelled = false;
    let created: YouTubePlayerApi | undefined;
    loadYouTubeApi().then(
      (api) => {
        if (cancelled) return;
        // The API replaces the element it is given, so it gets one React does not manage.
        const target = container.current!.appendChild(document.createElement('div'));
        created = new api.Player(target, {
          videoId,
          width: '100%',
          height: '100%',
          // Without its own controls and keys: the timeline knows what was cut away, YouTube does not.
          playerVars: { playsinline: 1, controls: 0, disablekb: 1, rel: 0, origin: window.location.origin },
          events: {
            // Its methods only exist from here on.
            onReady() {
              player.current = created!;
              ready();
            },
            onStateChange: () => changed(),
            onError: () => giveUp(),
          },
        });
      },
      () => cancelled || giveUp(),
    );
    // A click inside YouTube's frame would take the keyboard along, and with it every shortcut.
    const takeKeysBack = () =>
      window.setTimeout(() => {
        if (container.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      });
    window.addEventListener('blur', takeKeysBack);
    return () => {
      cancelled = true;
      window.removeEventListener('blur', takeKeysBack);
      window.clearTimeout(waiting.current);
      waiting.current = undefined;
      player.current = null;
      created?.destroy();
    };
  }, [videoId]);

  return <div ref={container} className="size-full bg-black" />;
}
