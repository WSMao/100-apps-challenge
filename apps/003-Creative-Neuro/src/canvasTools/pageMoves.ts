/**
 * Canvas Tools - moving and resizing Page objects like a manual drag / resize
 * Path: src/canvasTools/pageMoves.ts
 *
 * Shared by move_objects and update_object, so both end like the manual gesture. `movePageObjects` takes offsets (Page coordinates) and
 * optional new sizes, and:
 * - brings the other members of a moved object's Logical Group along by the same offset (with the
 *   Lock check), as selecting one member by hand selects the whole group,
 * - does not move an object again when a Frame containing it moves (the Frame carries it),
 * - ends a move like a manual drag: a moved object joins the Frame it now lies over, or leaves its
 *   Frame; joining a locked Frame is rejected (the batch then rolls the move back),
 * - ends a Frame resize like a manual resize: the Frame takes in what it now covers and lets go of
 *   what it no longer covers.
 */
import { isNodeDescendantOf, resolveAbsoluteNodePos } from '../utils/frameContainment.ts';
import type { NeuroNode } from '../types/index.ts';
import type { CanvasToolStore } from './types.ts';
import { requireUnlockedPageObject } from './pageObjects.ts';
import { groupIdOf, logicalGroupMembers } from './logicalGroups.ts';
import { assertFrameAcceptsObject } from './lock.ts';

export interface PageObjectMove {
  id: string;
  /** Offset in px; 0 / omitted keeps that coordinate. */
  dx?: number;
  dy?: number;
  width?: number;
  height?: number;
}

/** The offset that puts `node` at Page coordinates x / y (omitted: keeps that coordinate). */
export function offsetTo(node: NeuroNode, nodes: Record<string, NeuroNode>, x?: number, y?: number) {
  const absolute = resolveAbsoluteNodePos(node, nodes);
  return { dx: x === undefined ? 0 : x - absolute.x, dy: y === undefined ? 0 : y - absolute.y };
}

/**
 * Moves / resizes the named objects (already checked by the caller) and the rest of their Logical
 * Groups. Returns the ids of the objects it moved or resized itself (not those carried by a Frame),
 * named ones first.
 */
export function movePageObjects(store: CanvasToolStore, moves: readonly PageObjectMove[]): string[] {
  const state = store.getState();
  const pageIds = state.pages[state.activePageId]?.nodeIds ?? [];
  const byId = new Map(moves.map((move) => [move.id, move]));
  for (const move of moves) {
    if (!move.dx && !move.dy) continue;
    const groupId = groupIdOf(state.nodes[move.id]);
    if (!groupId) continue;
    for (const mate of logicalGroupMembers(state.nodes, pageIds, groupId)) {
      if (byId.has(mate)) continue;
      requireUnlockedPageObject(state, mate, 'move');
      byId.set(mate, { id: mate, dx: move.dx, dy: move.dy });
    }
  }

  const ids = [...byId.keys()];
  const named = new Set(moves.map((move) => move.id));
  // A Frame carries what is inside it: a group mate inside a moved Frame does not move again itself.
  const carried = (id: string) => ids.some((other) => other !== id && isNodeDescendantOf(id, other, state.nodes));
  const touched = ids.filter((id) => named.has(id) || !carried(id));
  for (const id of touched) {
    const { dx = 0, dy = 0, width, height } = byId.get(id)!;
    const { position } = store.getState().nodes[id];
    store.getState().setNodeBounds(id, {
      position: dx || dy ? { x: position.x + dx, y: position.y + dy } : undefined,
      width,
      height,
    });
  }

  const positioned = touched.filter((id) => byId.get(id)!.dx || byId.get(id)!.dy);
  if (positioned.length > 0) {
    store.getState().dropNodesIntoFrames(positioned);
    const { nodes } = store.getState();
    for (const id of positioned) {
      const parentId = nodes[id]?.parentId;
      if (parentId && parentId !== state.nodes[id]?.parentId) assertFrameAcceptsObject({ nodes, id: parentId }, id);
    }
  }
  for (const id of touched) {
    const { width, height } = byId.get(id)!;
    const resized = width !== undefined || height !== undefined;
    if (resized && state.nodes[id]?.type === 'frame') store.getState().captureNodesInFrame(id);
  }
  return touched;
}
