import type { Point, Size } from '../overlay/selection';

/** Puts a loupe beside `point`, on the other side near the right and bottom edges. */
export function loupeTransform(point: Point, bounds: Size): string {
  const x = point.x > bounds.width * 0.75 ? 'calc(-100% - 16px)' : '16px';
  const y = point.y > bounds.height * 0.7 ? 'calc(-100% - 16px)' : '16px';
  return `translate(${x}, ${y})`;
}
