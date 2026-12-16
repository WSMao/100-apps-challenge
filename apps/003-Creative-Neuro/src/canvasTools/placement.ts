/**
 * Canvas Tools - where a new object goes on the current Page (#278)
 * Path: src/canvasTools/placement.ts
 *
 * A position the model gives is used as is. A missing one comes from a free spot in what the user
 * sees (`visibleArea`), clear of every object on the Page (`findFreeSpot`); with only x or only y
 * given, the other one is searched along it. Without a visible area the missing coordinates are
 * those of the fixed spot (100, 100).
 *
 * The objects one batch placed that way form one block (#281): once the batch's calls have run,
 * the block gets the Page Auto Layout among its own objects (nothing else moves), and the block as
 * a whole goes to a free spot of the visible area, clear of every other object on the Page. A later
 * batch can extend the block (`earlierBlock`; the chat does so for all batches of one response):
 * when it places objects freely too, the whole block is laid out and placed again.
 *
 * `BatchPlacement` keeps one batch's bookkeeping; the create tools go through `placeFromPayload`.
 */
import type { BoundingBox, Point, Size } from '../types/index.ts';
import type { ProjectState } from '../store/useProjectStore.ts';
import type { NodeCreationPayload } from '../engine/interaction/interactionCreate.ts';
import { findFreeSpot, findFreeSpotAlong } from '../engine/placement/freeSpot.ts';
import { checkAABBCollision } from '../engine/placement/collision.ts';
import { objectSize } from '../engine/placement/objectSize.ts';
import type { CanvasToolContext, CanvasToolStore, VisibleArea } from './types.ts';

/** Where a new object goes when the model gives no position and there is no visible area. */
export const DEFAULT_POSITION: Point = { x: 100, y: 100 };

/** The `x` / `y` parameters of every tool that creates a Page object. */
export const positionProperties = {
  x: { type: 'number', description: 'Left edge in Page coordinates. Leave out x and y to use a free spot the user can see.' },
  y: { type: 'number', description: 'Top edge in Page coordinates (y grows downward).' },
} as const;

interface PositionArgs {
  x?: number;
  y?: number;
}

/**
 * Adds the object `payload` describes (built at any position, with the defaults of an object made by
 * hand), sized by `args.width` / `args.height` where given, at the position `ctx.placement` picks.
 * Returns its id.
 */
export function placeFromPayload(
  ctx: CanvasToolContext,
  args: PositionArgs & { width?: number; height?: number },
  payload: NodeCreationPayload
): string {
  const sized = {
    ...payload,
    ...(args.width !== undefined ? { width: args.width } : {}),
    ...(args.height !== undefined ? { height: args.height } : {}),
  };
  return ctx.placement.place(ctx.store, args, objectSize(sized), (position) => ctx.store.getState().addNode({ ...sized, position }));
}

/** One batch's placement of new objects: where each goes, the block they form, which ended up out of view. */
export class BatchPlacement {
  /** New Page objects that got a free spot because the model gave no position (#281). */
  private readonly freely: string[] = [];
  /** New objects placed beside the visible area. */
  private beside: string[] = [];
  private blockIds: string[];

  /**
   * `earlierBlock`: Page objects earlier batches placed freely that belong to the same block (the
   * same chat response); when this batch places objects freely too, the whole block is laid out
   * and placed again.
   */
  constructor(readonly visibleArea?: VisibleArea, private readonly earlierBlock: readonly string[] = []) {
    this.blockIds = [...earlierBlock];
  }

  /** The new objects placed beside the visible area (the view should follow them). */
  get placedBeside(): readonly string[] {
    return this.beside;
  }

  /** The block after `placeBlock`: `earlierBlock` and this batch's freely placed objects still on the Page. */
  get block(): readonly string[] {
    return this.blockIds;
  }

  /**
   * Creates a new object of `size` with `create(position)` and returns its id. The position is
   * `args.x` / `args.y` where given; a missing one comes from a free spot as described above.
   */
  place(store: CanvasToolStore, args: PositionArgs, size: Size, create: (position: Point) => string): string {
    if (args.x !== undefined && args.y !== undefined) return create({ x: args.x, y: args.y });
    const area = this.visibleArea;
    if (!area) return create({ x: args.x ?? DEFAULT_POSITION.x, y: args.y ?? DEFAULT_POSITION.y });
    const obstacles = pageObjectBoxes(store.getState());
    // With one coordinate given, the other is searched along it; failing that, taken from a free spot as if none were given.
    const spot =
      (args.x !== undefined || args.y !== undefined ? findFreeSpotAlong(area, size, obstacles, args) : undefined) ??
      findFreeSpot(area, size, obstacles);
    const id = create({ x: args.x ?? Math.round(spot.x), y: args.y ?? Math.round(spot.y) });
    if (!spot.inside) this.beside.push(id);
    if (args.x === undefined && args.y === undefined) this.freely.push(id);
    return id;
  }

  /**
   * Lays out the block of objects the batch placed freely (see above), together with `earlierBlock`,
   * and moves it as a whole to a free spot of the visible area; a block placed beside the area
   * counts as placed beside. Nothing moves when this batch placed nothing freely. Runs
   * inside the batch's Undo step. Nothing to do without a visible area, or when the Page has
   * Continuous Auto Layout on (the Page's own layout already placed everything).
   *
   * A block with no Connectors that only fits beside the area, although each of its objects already
   * lies in a free spot inside it, stays as it is: gathering unconnected objects is not worth taking
   * them out of view.
   */
  placeBlock(store: CanvasToolStore): void {
    const state = store.getState();
    const page = state.pages[state.activePageId];
    // Deleted, moved into a Frame (they then go along with it) or on another Page: not in the block.
    const onPage = (id: string) => Boolean(state.nodes[id] && !state.nodes[id].parentId && page?.nodeIds.includes(id));
    const ids = [...new Set([...this.earlierBlock, ...this.freely])].filter(onPage);
    this.blockIds = ids;
    const area = this.visibleArea;
    if (!area || !page || page.continuousLayout === true || !this.freely.some(onPage)) return;

    const inBlock = new Set(ids);
    const boxes = pageObjectBoxes(state);
    const others = boxes.filter((b) => !inBlock.has(b.id));
    const current = boxes.filter((b) => inBlock.has(b.id));
    if (ids.length > 1) {
      const layout = state.previewPageObjectsLayout(ids);
      if (layout && layout.connectors === 0) {
        const laid = enclosing(layout.nodes.filter((n) => inBlock.has(n.id)).map(nodeBox));
        const fitsInside = findFreeSpot(area, { width: laid.width, height: laid.height }, others).inside;
        if (!fitsInside && current.every((b) => isInside(b, area)) && allApart([...current, ...others])) return;
      }
      if (layout) state.applyPageObjectsLayout(layout);
    }
    const block = enclosing(pageObjectBoxes(store.getState()).filter((b) => inBlock.has(b.id)));
    const spot = findFreeSpot(area, { width: block.width, height: block.height }, others);
    // Where the block ends up decides whether the view must follow, not where its objects started.
    this.beside = this.beside.filter((id) => !inBlock.has(id));
    const dx = Math.round(spot.x - block.x);
    const dy = Math.round(spot.y - block.y);
    for (const id of ids) {
      const { position } = store.getState().nodes[id];
      store.getState().setNodeBounds(id, { position: { x: position.x + dx, y: position.y + dy } });
    }
    if (!spot.inside) this.beside.push(...ids);
  }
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

function nodeBox(node: { position: Point; width?: number; height?: number; measured?: { width?: number; height?: number } }): BoundingBox {
  return { x: node.position.x, y: node.position.y, ...objectSize(node) };
}
