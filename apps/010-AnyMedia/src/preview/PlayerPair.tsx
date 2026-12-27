import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import type { PlayerHandle, PlayerProps, SinglePlayer, SinglePlayerProps } from './player.ts';

interface Props extends Omit<PlayerProps, 'ref'> {
  ref: Ref<PlayerHandle>;
  /** There are parts to skip between, so a second player is worth having. */
  pair: boolean;
  /** Renders one player. */
  children(props: SinglePlayerProps): ReactNode;
}

/** How much of the video before the place the one behind plays unseen, so that it is well on its way. */
const runUp = 0.5;
/** Rather this much early than late: a few pictures less are not seen, a picture that stands still is. */
const margin = 0.06;
/** Seconds a player takes to get moving, until that has been measured.. */
const usualDelay = 0.25;

/**
 * Two players of the same video, one in front of the other. While one plays, the other waits just before the
 * next place to skip to. A player takes a moment to get moving, so it starts early, unseen and unheard, and
 * comes to the front when it gets to the place.
 */
export function PlayerPair({ ref, pair, children, onReady, onPlayChange, onUnavailable }: Props) {
  const first = useRef<SinglePlayer>(null);
  const second = useRef<SinglePlayer>(null);
  const players = [first, second];
  /** The one in front. Kept apart from the state, which only follows when the page is drawn. */
  const front = useRef(0);
  const [drawnFront, setDrawnFront] = useState(0);
  const [spare, setSpare] = useState<'none' | 'there' | 'broken'>('none');
  // It stays from then on: loading it again would take the site's time again.
  if (pair && spare === 'none') setSpare('there');

  /** What the one behind was sent for. `from` is where it waits, `started` when it was told to play. */
  const cue = useRef<{ seconds: number; from: number; started: number | null } | null>(null);
  const delay = useRef(usualDelay);
  /** To start the one behind, or to bring it to the front, at the right moment. */
  const timer = useRef<number | undefined>(undefined);
  /** The one in front has got to its end and stands still until the other one is there. */
  const holding = useRef(false);

  const inFront = () => players[front.current]!.current;
  const behind = () => players[1 - front.current]!.current;

  function standDown() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    holding.current = false;
    if (cue.current?.started) behind()?.pause();
    cue.current = null;
  }

  function change() {
    const now = inFront();
    front.current = 1 - front.current;
    setDrawnFront(front.current);
    timer.current = undefined;
    holding.current = false;
    cue.current = null;
    inFront()?.mute(false);
    now?.pause();
  }

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useImperativeHandle(ref, () => ({
    currentTime: () => (holding.current ? null : (inFront()?.currentTime() ?? null)),
    seek(seconds) {
      standDown();
      inFront()?.seek(seconds);
    },
    duration: () => inFront()?.duration() ?? 0,
    play: (rate) => inFront()?.play(rate),
    pause() {
      standDown();
      inFront()?.pause();
    },
    isPaused: () => !holding.current && (inFront()?.isPaused() ?? true),
    hasEnded: () => !holding.current && (inFront()?.hasEnded() ?? false),
    get maxRate() {
      return inFront()?.maxRate ?? 0;
    },
    prepare(seconds) {
      standDown();
      if (seconds === null) return;
      const from = Math.max(0, seconds - runUp);
      cue.current = { seconds, from, started: null };
      behind()?.seek(from);
    },
    approach(left, rate) {
      const next = behind();
      const now = cue.current;
      if (!now || !next) return;
      if (now.started !== null) {
        // Learns how long it took, for the next time.
        const gone = (next.currentTime() ?? now.from) - now.from;
        // Its speed is left alone: a change of that makes Safari's player stop for a moment as well.
        if (gone > 0.05) delay.current = Math.min(1, Math.max(0, (performance.now() - now.started) / 1000 - gone / rate));
        return;
      }
      const early = left - margin - delay.current - (now.seconds - now.from) / rate;
      if (early > 0.06 || timer.current !== undefined) return;
      timer.current = window.setTimeout(() => {
        timer.current = undefined;
        if (cue.current !== now || !next.waitsAt(now.from)) return;
        now.started = performance.now();
        next.mute(true);
        next.play(rate);
      }, Math.max(0, early * 1000));
    },
    skipTo(seconds, rate) {
      const next = behind();
      const now = inFront();
      const time = next?.currentTime() ?? null;
      const wait = time === null ? Infinity : (seconds - time) / rate;
      if (cue.current?.seconds !== seconds || cue.current.started === null || wait > runUp + usualDelay) {
        standDown();
        now?.seek(seconds);
        if (now?.hasEnded() || now?.isPaused()) now.play(rate);
        return;
      }
      if (wait <= 0.02) return change();
      holding.current = true;
      now?.pause();
      const look = () => {
        const left = (seconds - (next!.currentTime() ?? 0)) / rate;
        if (left <= 0.02) change();
        else timer.current = window.setTimeout(look, Math.min(20, left * 1000));
      };
      look();
    },
  }));

  return players.slice(0, spare === 'there' ? 2 : 1).map((player, index) => (
    <div key={index} inert={index !== drawnFront} className={`absolute inset-0 ${index === drawnFront ? 'z-1' : ''}`}>
      {children({
        ref: player,
        inFront: index === drawnFront,
        onReady() {
          if (index === front.current) onReady();
          else if (cue.current !== null) player.current?.seek(cue.current.from);
        },
        onPlayChange: () => index === front.current && onPlayChange(),
        onUnavailable() {
          if (index === front.current) onUnavailable();
          // It goes on with the one there is.
          else setSpare('broken');
        },
      })}
    </div>
  ));
}
