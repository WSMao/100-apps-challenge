/**
 * Creative-Neuro Algorithmic Engine - Free spot in a visible area (#278)
 * Path: src/engine/placement/freeSpot.ts
 *
 * Where to put a new object (or a block of objects, as one box) of a given size so it lies inside
 * the visible area and keeps the usual safety margin (`checkAABBCollision`) to every obstacle.
 * Pure; knows nothing of nodes or the store.
 *
 * Candidate spots are the area's middle and edges and the spots just clear of each obstacle
 * (one margin to its right / left / below / above); the free one nearest the area's middle wins.
 */
import type { BoundingBox, Size } from '../../types/index.ts';
import { checkAABBCollision } from './collision.ts';

export interface FreeSpot {
  /** Top-left corner of the new box. */
  x: number;
  y: number;
  /** True when the spot lies wholly inside the area. */
  inside: boolean;
}

/** The safety margin of `checkAABBCollision`, also kept to the area's edges when there is room. */
const MARGIN = 24;

export function findFreeSpot(area: BoundingBox, size: Size, obstacles: readonly BoundingBox[]): FreeSpot {
  const xs = candidates(area.x, area.width, size.width, obstacles.map((o) => [o.x, o.width]));
  const ys = candidates(area.y, area.height, size.height, obstacles.map((o) => [o.y, o.height]));
  const middle = { x: area.x + (area.width - size.width) / 2, y: area.y + (area.height - size.height) / 2 };
  const isInside = (x: number, y: number) =>
    x >= area.x && y >= area.y && x + size.width <= area.x + area.width && y + size.height <= area.y + area.height;

  const spots: Array<{ x: number; y: number; inside: boolean; distance: number }> = [];
  for (const x of xs) {
    for (const y of ys) {
      spots.push({ x, y, inside: isInside(x, y), distance: Math.hypot(x - middle.x, y - middle.y) });
    }
  }
  spots.sort((a, b) => Number(b.inside) - Number(a.inside) || a.distance - b.distance);
  // Always found: with no obstacles the middle is free, else the spot right of the rightmost one.
  const spot = spots.find(({ x, y }) => !obstacles.some((o) => checkAABBCollision({ x, y, ...size }, o, MARGIN)))!;
  return { x: spot.x, y: spot.y, inside: spot.inside };
}

/** Candidate starts along one axis: the area's middle and edges, and next to each obstacle. */
function candidates(start: number, length: number, size: number, obstacles: Array<[number, number]>): number[] {
  const values = [
    start + (length - size) / 2,
    start + MARGIN,
    start + length - size - MARGIN,
    start,
    start + length - size,
    // Beside the area, for when nothing fits inside it.
    start + length + MARGIN,
    start - size - MARGIN,
  ];
  for (const [obstacleStart, obstacleLength] of obstacles) {
    values.push(obstacleStart + obstacleLength + MARGIN, obstacleStart - size - MARGIN);
  }
  return [...new Set(values)];
}
