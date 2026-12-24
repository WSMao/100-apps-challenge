/**
 * Distances for hit testing. A shape is its signed distance in pixels: negative inside,
 * positive outside.
 */
import type { Point } from './document';

export type Distance = (x: number, y: number) => number;

export function segment(a: Point, b: Point, width: number): Distance {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  return (x, y) => {
    const t = length && Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length));
    const px = x - a.x - t * dx;
    const py = y - a.y - t * dy;
    return Math.hypot(px, py) - width / 2;
  };
}

export function triangle(a: Point, b: Point, c: Point): Distance {
  const edges = union(segment(a, b, 0), segment(b, c, 0), segment(c, a, 0));
  const side = (p: Point, q: Point, x: number, y: number) =>
    (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x);
  return (x, y) => {
    const ab = side(a, b, x, y);
    const bc = side(b, c, x, y);
    const ca = side(c, a, x, y);
    const inside = (ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0);
    return inside ? -edges(x, y) : edges(x, y);
  };
}

export function union(...shapes: Distance[]): Distance {
  return (x, y) => {
    let nearest = Infinity;
    for (let i = 0; i < shapes.length; i++) nearest = Math.min(nearest, shapes[i](x, y));
    return nearest;
  };
}
