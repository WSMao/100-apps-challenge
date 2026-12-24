import type { Ref } from 'react';

/** What the rest of the interface may ask of the preview, whichever player is showing. */
export interface PlayerHandle {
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
