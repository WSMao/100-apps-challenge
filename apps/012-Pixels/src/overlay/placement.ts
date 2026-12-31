/** Where things drawn over the frozen frame go, as CSS shares of it. */
import type { PixelRect, Size } from './selection';

export const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

export const boxOf = (rect: PixelRect, frame: Size) => ({
  left: percent(rect.x, frame.width),
  top: percent(rect.y, frame.height),
  width: percent(rect.width, frame.width),
  height: percent(rect.height, frame.height),
});

/** Beside the selection: below it if there is room, else just inside its bottom edge. */
export function besideSelection(rect: PixelRect, frame: Size) {
  const bottom = rect.y + rect.height;
  const fromLeft = rect.x + rect.width < frame.width / 2;
  const inside = bottom > frame.height * 0.9;
  return {
    left: percent(fromLeft ? rect.x : rect.x + rect.width, frame.width),
    top: percent(bottom, frame.height),
    transform: `translate(${fromLeft ? '0' : '-100%'}, ${inside ? 'calc(-100% - 8px)' : '8px'})`,
  };
}
