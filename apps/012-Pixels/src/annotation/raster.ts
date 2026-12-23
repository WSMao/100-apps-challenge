/**
 * Anti-aliased drawing straight into an RGBA buffer, so that compositing gives the same
 * pixels on screen, in the output and under test. A shape is its signed distance in
 * pixels: negative inside, positive outside.
 */
import type { PixelImage } from '../ipc/pixels';
import type { Point } from './document';

export type Distance = (x: number, y: number) => number;

export interface Bounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export function segment(a: Point, b: Point, width: number): Distance {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  return (x, y) => {
    const t = length && Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length));
    // Not Math.hypot: this runs once per pixel and hypot is several times slower.
    const px = x - a.x - t * dx;
    const py = y - a.y - t * dy;
    return Math.sqrt(px * px + py * py) - width / 2;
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

/** Tiles further than this from the shape are skipped, so a long diagonal stays cheap. */
const TILE = 16;
const TILE_REACH = TILE * Math.SQRT1_2 + 1;

/** Blends `color` (`#rrggbb`) over the pixels the shape covers. */
export function ink(image: PixelImage, color: string, bounds: Bounds, distance: Distance) {
  const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const left = Math.max(0, Math.floor(bounds.left));
  const top = Math.max(0, Math.floor(bounds.top));
  const right = Math.min(image.width, Math.ceil(bounds.right));
  const bottom = Math.min(image.height, Math.ceil(bounds.bottom));
  for (let ty = top; ty < bottom; ty += TILE) {
    for (let tx = left; tx < right; tx += TILE) {
      if (distance(tx + TILE / 2, ty + TILE / 2) > TILE_REACH) continue;
      for (let y = ty; y < Math.min(bottom, ty + TILE); y++) {
        for (let x = tx; x < Math.min(right, tx + TILE); x++) {
          const coverage = Math.min(1, 0.5 - distance(x + 0.5, y + 0.5));
          if (coverage > 0) blend(image.data, (y * image.width + x) * 4, rgb, coverage);
          // A distance also says how many of the next pixels cannot be reached either.
          else x += Math.floor(-coverage);
        }
      }
    }
  }
}

function blend(data: Uint8ClampedArray, at: number, rgb: number[], alpha: number) {
  const under = (data[at + 3] / 255) * (1 - alpha);
  const out = alpha + under;
  for (let i = 0; i < 3; i++) data[at + i] = (rgb[i] * alpha + data[at + i] * under) / out;
  data[at + 3] = out * 255;
}
