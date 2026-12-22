import type { Ref } from 'react';

/** What the rest of the interface may ask of the preview, whichever player is showing. */
export interface PlayerHandle {
  /** Seconds from the start. 0 until the player is ready. */
  currentTime(): number;
  seek(seconds: number): void;
  /** Length of the video in seconds. 0 until the player knows it. */
  duration(): number;
}

export interface PlayerProps {
  ref: Ref<PlayerHandle>;
  /** Also called once the length is known. */
  onTimeChange(seconds: number): void;
  /** The player cannot show this video. */
  onUnavailable(): void;
}
