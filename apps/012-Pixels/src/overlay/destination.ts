/** Where a finished capture goes, decided by the modifier keys held. */
import type { Destination, Modifier } from '../settings/settings';

/** The image always gets an editor tab; this is what happens besides. */
export interface CaptureDestination {
  copy: boolean;
  /** What comes up afterwards; `none` leaves the editor where it is. */
  show: 'editor' | 'toolbar' | 'none';
}

/**
 * `hotkey` holds the modifiers of the global shortcut that started the capture; they do
 * not count. Holding both destination modifiers copies and shows the toolbar.
 */
export function destination(
  held: readonly Modifier[],
  hotkey: readonly Modifier[],
  configured: Record<Destination, Modifier>,
): CaptureDestination {
  const picked = (modifier: Modifier) => held.includes(modifier) && !hotkey.includes(modifier);
  const copy = picked(configured.clipboard);
  const show = picked(configured.toolbar) ? 'toolbar' : copy ? 'none' : 'editor';
  return { copy, show };
}
