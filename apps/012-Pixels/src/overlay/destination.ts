/** Where a finished capture goes, decided by the modifier keys held. */
import type { DestinationChoice, Modifier } from '../settings/settings';

/** What comes up afterwards; `none` leaves the editor where it is. */
export type Show = 'editor' | 'toolbar' | 'none';

/** The image always gets an editor tab; this is what happens besides. */
export interface CaptureDestination {
  copy: boolean;
  show: Show;
}

/**
 * `hotkey` holds the modifiers of the global shortcut that started the capture; they do
 * not count. Holding both destination modifiers copies and shows the toolbar.
 */
export function destination(
  held: readonly Modifier[],
  hotkey: readonly Modifier[],
  configured: Record<DestinationChoice, Modifier>,
): CaptureDestination {
  const picked = (modifier: Modifier) => held.includes(modifier) && !hotkey.includes(modifier);
  const copy = picked(configured.clipboard);
  const show = picked(configured.toolbar) ? 'toolbar' : copy ? 'none' : 'editor';
  return { copy, show };
}
