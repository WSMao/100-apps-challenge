import type { Ref } from 'react';

/** What the rest of the interface may ask of the preview, whichever player is showing. */
export interface PlayerHandle {
  /** Seconds from the start. 0 until the player is ready. */
  currentTime(): number;
  seek(seconds: number): void;
}

export interface PlayerProps {
  ref: Ref<PlayerHandle>;
  onTimeChange(seconds: number): void;
  /** The player cannot show this video. */
  onUnavailable(): void;
}
