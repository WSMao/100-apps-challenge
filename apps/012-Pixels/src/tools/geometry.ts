import type { Point, Size } from '../overlay/selection';

/** The image pixels covered by the span between two viewport (CSS) points. */
export function measureSpan(from: Point, to: Point, viewport: Size, image: Size) {
  const width = Math.abs(to.x - from.x) * (image.width / viewport.width);
  const height = Math.abs(to.y - from.y) * (image.height / viewport.height);
  return { length: Math.hypot(width, height), width, height };
}

/** Degrees (0 to 180) between the arms `vertex → a` and `vertex → b`. */
export function angleBetween(vertex: Point, a: Point, b: Point): number {
  const heading = (p: Point) => Math.atan2(p.y - vertex.y, p.x - vertex.x);
  const turn = (Math.abs(heading(a) - heading(b)) * 180) / Math.PI;
  return turn > 180 ? 360 - turn : turn;
}

/** `to` turned about `from` onto the nearest multiple of 45 degrees. */
export function snapAngle(from: Point, to: Point): Point {
  const step = Math.PI / 4;
  const heading = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / step) * step;
  const reach = Math.hypot(to.x - from.x, to.y - from.y);
  return { x: from.x + reach * Math.cos(heading), y: from.y + reach * Math.sin(heading) };
}

/**
 * Where to put a readout next to `anchor`, as CSS offsets. It flips to the far side
 * when there is no room, anchoring by the opposite edge so its width does not matter.
 */
export function labelPosition(anchor: Point, viewport: Size) {
  const gap = 16;
  const room = { width: 280, height: 48 };
  return {
    ...(anchor.x + room.width < viewport.width
      ? { left: anchor.x + gap }
      : { right: viewport.width - anchor.x + gap }),
    ...(anchor.y + room.height < viewport.height
      ? { top: anchor.y + gap }
      : { bottom: viewport.height - anchor.y + gap }),
  };
}
