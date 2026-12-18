/**
 * Relative positions in the picture to positions inside a Diagram (spec #253, #306). Pure.
 * Path: src/imageToGraphic/diagramPlacement.ts
 *
 * The picture gives each node a left/top (0..1). They are scaled onto a fixed working area, then spread
 * apart (never moved closer) until no two objects overlap, so the order and relative arrangement of the
 * picture is kept. When any node has no usable position nothing is placed here and the caller uses the
 * Diagram's own Auto Layout instead.
 */
import { FRAME_CONTENT_PADDING } from '../utils/frameContainment.ts';

/** Working area (px) the 0..1 positions are scaled onto before the overlap spread. */
export const PLACEMENT_AREA = { width: 1200, height: 800 } as const;
const GAP = 16;
const MAX_SPREAD_STEPS = 40;
const SPREAD_FACTOR = 1.15;
export const PLACEMENT_ORIGIN = 40;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlacementInput {
  id: string;
  /** Left / top of the object in the picture, 0..1 (anything else means "no position"). */
  x?: number;
  y?: number;
  width: number;
  height: number;
}

const unit = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;

/** True when every item has a usable left and top. */
export function hasCompletePositions(items: PlacementInput[]): boolean {
  return items.length > 0 && items.every((item) => unit(item.x) && unit(item.y));
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width + GAP && b.x < a.x + a.width + GAP && a.y < b.y + b.height + GAP && b.y < a.y + a.height + GAP;

function anyOverlap(rects: Rect[]): boolean {
  for (let i = 0; i < rects.length; i += 1) for (let j = i + 1; j < rects.length; j += 1) if (overlaps(rects[i], rects[j])) return true;
  return false;
}

/**
 * Absolute rectangles (Diagram coordinates, top-left at PLACEMENT_ORIGIN) by item id; null when positions are
 * missing. The same input always gives the same output.
 */
export function placeByPicture(items: PlacementInput[]): Map<string, Rect> | null {
  if (!hasCompletePositions(items)) return null;
  const at = (k: number) =>
    items.map((item) => ({
      x: (item.x as number) * PLACEMENT_AREA.width * k,
      y: (item.y as number) * PLACEMENT_AREA.height * k,
      width: item.width,
      height: item.height,
    }));
  let k = 1;
  let rects = at(k);
  for (let step = 0; step < MAX_SPREAD_STEPS && anyOverlap(rects); step += 1) {
    k *= SPREAD_FACTOR;
    rects = at(k);
  }
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const result = new Map<string, Rect>();
  items.forEach((item, i) => {
    result.set(item.id, { ...rects[i], x: Math.round(rects[i].x - minX + PLACEMENT_ORIGIN), y: Math.round(rects[i].y - minY + PLACEMENT_ORIGIN) });
  });
  return result;
}

/** The smallest Frame rectangle around `rects` with the manual Frame padding. */
export function frameAround(rects: Rect[]): Rect {
  const { side, top } = FRAME_CONTENT_PADDING;
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.width));
  const maxY = Math.max(...rects.map((r) => r.y + r.height));
  return { x: minX - side, y: minY - top, width: maxX - minX + 2 * side, height: maxY - minY + top + side };
}
