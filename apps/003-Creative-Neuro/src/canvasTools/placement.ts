/**
 * Canvas Tools - where a new object goes on the current Page (#278)
 * Path: src/canvasTools/placement.ts
 *
 * A position the model gives is used as is. A missing one comes from a free spot in what the user
 * sees (`visibleArea`), clear of every object on the Page (`findFreeSpot`); without a visible area
 * it is the fixed spot (100, 100).
 */
import type { BoundingBox, Point, Size } from '../types/index.ts';
import type { ProjectState } from '../store/useProjectStore.ts';
import { findFreeSpot } from '../engine/placement/freeSpot.ts';
import type { CanvasToolContext } from './types.ts';

/** Where a new object goes when the model gives no position and there is no visible area. */
export const DEFAULT_POSITION: Point = { x: 100, y: 100 };

/**
 * Creates a new Page object of `size` with `create(position)` and returns its id. The position is
 * `args.x` / `args.y` where given; otherwise a free spot as described above. An object placed
 * beside the visible area is listed in `ctx.placedBeside`.
 */
export function placeNewObject(
  ctx: CanvasToolContext,
  args: { x?: number; y?: number },
  size: Size,
  create: (position: Point) => string
): string {
  if (args.x !== undefined && args.y !== undefined) return create({ x: args.x, y: args.y });
  if (!ctx.visibleArea) return create({ x: args.x ?? DEFAULT_POSITION.x, y: args.y ?? DEFAULT_POSITION.y });
  const spot = findFreeSpot(ctx.visibleArea, size, pageObjectBoxes(ctx.store.getState()));
  const id = create({ x: args.x ?? Math.round(spot.x), y: args.y ?? Math.round(spot.y) });
  if (!spot.inside) ctx.placedBeside.push(id);
  return id;
}

/** The boxes of the objects directly on the current Page (objects inside a Frame lie within it). */
export function pageObjectBoxes(state: ProjectState): BoundingBox[] {
  const ids = state.pages[state.activePageId]?.nodeIds ?? [];
  return ids.flatMap((id) => {
    const node = state.nodes[id];
    if (!node || node.parentId) return [];
    return [{
      x: node.position.x,
      y: node.position.y,
      width: node.width ?? node.measured?.width ?? 160,
      height: node.height ?? node.measured?.height ?? 60,
    }];
  });
}
