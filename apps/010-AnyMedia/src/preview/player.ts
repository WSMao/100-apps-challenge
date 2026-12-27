import type { Ref } from 'react';

/** One player of the video, YouTube's or the browser's. */
export interface SinglePlayer {
  /** Seconds from the start. Null while it is not ready, or on its way to another place. */
  currentTime(): number | null;
  /** Shows the picture there. Asked faster than it can follow, it goes to the last place asked for. */
  seek(seconds: number): void;
  /** Length of the video in seconds. 0 until the player knows it. */
  duration(): number;
  play(rate: number): void;
  pause(): void;
  isPaused(): boolean;
  hasEnded(): boolean;
  /** The fastest it can play. */
  maxRate: number;
  mute(on: boolean): void;
  /** Stopped at that place, with the picture there, and able to play on at once. */
  waitsAt(seconds: number): boolean;
}

/** What the rest of the interface may ask of the preview, whichever player is showing. */
export interface PlayerHandle extends Omit<SinglePlayer, 'waitsAt' | 'mute'> {
  /** It will be asked to skip to this place next. Null when there is none. */
  prepare(seconds: number | null): void;
  /** That will be in `left` seconds, playing at this rate. Told again and again on the way. */
  approach(left: number, rate: number): void;
  /** Plays on from another place, without a pause when that was prepared. */
  skipTo(seconds: number, rate: number): void;
}

export interface PlayerProps {
  ref: Ref<PlayerHandle>;
  /** The player is ready, and may know the length. */
  onReady(): void;
  /** It started or stopped, also when that was not asked for here. */
  onPlayChange(): void;
  /** The player cannot show this video. */
  onUnavailable(): void;
}

export interface SinglePlayerProps extends Omit<PlayerProps, 'ref'> {
  ref: Ref<SinglePlayer>;
  /** The one the person sees. */
  inFront: boolean;
}
