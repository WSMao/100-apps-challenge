/**
 * Canvas Tools - where a new object goes on the current Page (#278)
 * Path: src/canvasTools/placement.ts
 *
 * A position the model gives is used as is. A missing one comes from a free spot in what the user
 * sees (`visibleArea`), clear of every object on the Page (`findFreeSpot`); without a visible area
 * it is the fixed spot (100, 100).
 *
 * The objects one batch placed that way form one block (#281): once the batch's calls have run,
 * the block gets the Page Auto Layout among its own objects (nothing else moves), and the block as
 * a whole goes to a free spot of the visible area, clear of every other object on the Page.
 */
import type { BoundingBox, NeuroNode, Point, Size } from '../types/index.ts';
import type { ProjectState } from '../store/useProjectStore.ts';
import { findFreeSpot } from '../engine/placement/freeSpot.ts';
import { checkAABBCollision } from '../engine/placement/collision.ts';
import { pageObjectsLayout } from '../store/slices/pageLayout.ts';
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
  if (args.x === undefined && args.y === undefined) ctx.placedFreely.push(id);
  return id;
}

/**
 * Lays out the block of objects the batch placed freely (see above) and moves it as a whole to a
 * free spot of the visible area. A block placed beside the area is listed in `ctx.placedBeside`.
 * Runs inside the batch's Undo step. Nothing to do without a visible area, or when the Page has
 * Continuous Auto Layout on (the Page's own layout already placed everything).
 *
 * A block with no Connectors that only fits beside the area, although each of its objects already
 * lies in a free spot inside it, stays as it is: gathering unconnected objects is not worth taking
 * them out of view.
 */
export function placeBlock(ctx: CanvasToolContext): void {
  const state = ctx.store.getState();
  const page = state.pages[state.activePageId];
  // Deleted later in the batch, or moved into a Frame (they then go along with it): not in the block.
  const ids = ctx.placedFreely.filter((id) => state.nodes[id] && !state.nodes[id].parentId);
  const area = ctx.visibleArea;
  if (!area || !page || page.continuousLayout === true || ids.length === 0) return;

  const inBlock = new Set(ids);
  const boxes = pageObjectBoxes(state);
  const others = boxes.filter((b) => !inBlock.has(b.id));
  const current = boxes.filter((b) => inBlock.has(b.id));
  if (ids.length > 1) {
    const preview = pageObjectsLayout(state, state.activePageId, ids);
    if (preview && preview.connectors === 0) {
      const laid = enclosing(preview.nodes.filter((n) => inBlock.has(n.id)).map(nodeBox));
      const fitsInside = findFreeSpot(area, { width: laid.width, height: laid.height }, others).inside;
      if (!fitsInside && current.every((b) => isInside(b, area)) && allApart([...current, ...others])) return;
    }
    state.autoLayoutPageObjects(ids);
  }
  const block = enclosing(pageObjectBoxes(ctx.store.getState()).filter((b) => inBlock.has(b.id)));
  const spot = findFreeSpot(area, { width: block.width, height: block.height }, others);
  // Where the block ends up decides whether the view must follow, not where its objects started.
  ctx.placedBeside = ctx.placedBeside.filter((id) => !inBlock.has(id));
  const dx = Math.round(spot.x - block.x);
  const dy = Math.round(spot.y - block.y);
  for (const id of ids) {
    const { position } = ctx.store.getState().nodes[id];
    ctx.store.getState().setNodeBounds(id, { position: { x: position.x + dx, y: position.y + dy } });
  }
  if (!spot.inside) ctx.placedBeside.push(...ids);
}

function isInside(box: BoundingBox, area: BoundingBox): boolean {
  return box.x >= area.x && box.y >= area.y && box.x + box.width <= area.x + area.width && box.y + box.height <= area.y + area.height;
}

function allApart(boxes: BoundingBox[]): boolean {
  return boxes.every((a, i) => boxes.slice(i + 1).every((b) => !checkAABBCollision(a, b, 0)));
}

function enclosing(boxes: BoundingBox[]): BoundingBox {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
}

/** The boxes of the objects directly on the current Page (objects inside a Frame lie within it). */
export function pageObjectBoxes(state: ProjectState): Array<BoundingBox & { id: string }> {
  const ids = state.pages[state.activePageId]?.nodeIds ?? [];
  return ids.flatMap((id) => {
    const node = state.nodes[id];
    if (!node || node.parentId) return [];
    return [{ id, ...nodeBox(node) }];
  });
}

function nodeBox(node: NeuroNode): BoundingBox {
  return {
    x: node.position.x,
    y: node.position.y,
    width: node.width ?? node.measured?.width ?? 160,
    height: node.height ?? node.measured?.height ?? 60,
  };
}
