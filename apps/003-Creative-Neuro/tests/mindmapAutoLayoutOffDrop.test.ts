import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import {
  createStandaloneMindMapPayload,
  computeMindMapDragPreview,
  computeMindMapGroupDragPreview,
  computeMindMapLiveDragDocument,
  computeMindMapGroupLiveDragDocument,
  getMindMapDragSlotNodes,
  getMindMapGroupDragSlotNodes,
  getMindMapParentId,
  getMindMapChildrenIds,
  computeMindMapSummaryBounds,
} from '../src/engine/index.ts';
import type { MindMapDocument } from '../src/types/index.ts';

/**
 * #110 follow-up (docs/PRD.md MindMap story 22): with Auto Layout OFF a drag that changes structure
 * (attach / re-order / detach, single node or group) drops the nodes EXACTLY where the pointer released them.
 * Subtrees travel rigidly, no other node is re-laid out, and the preview only shows the branch change /
 * target highlight (never a relocated slot). Auto Layout ON keeps re-laying out the tree.
 * Seams: store commit actions + engine preview / live-drag / slot helpers.
 */
function seed(autoLayout: boolean) {
  const s = useProjectStore.getState();
  const mmId = s.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
  const get = () => useProjectStore.getState();
  const root = get().nodes[mmId].data.mindmap!.mainRootId!;
  const A = get().addMindMapChild([mmId], root, 'A')!;
  const A1 = get().addMindMapChild([mmId], A, 'A1')!;
  const B = get().addMindMapChild([mmId], root, 'B')!;
  const B1 = get().addMindMapChild([mmId], B, 'B1')!;
  const C = get().addMindMapChild([mmId], root, 'C')!;
  const D = get().addMindMapChild([mmId], root, 'D')!;
  const E = get().addMindMapChild([mmId], root, 'E')!;
  get().setMindMapAutoLayout([mmId], true); // lay the tree out once ...
  get().setMindMapAutoLayout([mmId], autoLayout); // ... then pick the mode under test
  return { mmId, root, A, A1, B, B1, C, D, E };
}
const doc = (mmId: string): MindMapDocument => useProjectStore.getState().nodes[mmId].data.mindmap!;
const node = (mmId: string, id: string) => doc(mmId).nodes.find((n) => n.id === id)!;
const posOf = (mmId: string, id: string) => node(mmId, id).position;
const parentOf = (mmId: string, id: string) => getMindMapParentId(doc(mmId), id);
const kids = (mmId: string, id: string) => getMindMapChildrenIds(doc(mmId), id);
const widthOf = (mmId: string, id: string) => node(mmId, id).width ?? 156;
const allPositions = (mmId: string) => Object.fromEntries(doc(mmId).nodes.map((n) => [n.id, { ...n.position }]));
/** dx,dy that put `id`'s box immediately right of `targetId` (attach zone). */
const toRightOf = (mmId: string, id: string, targetId: string) => {
  const n = node(mmId, id);
  const t = node(mmId, targetId);
  return { dx: t.position.x + widthOf(mmId, targetId) + 20 - n.position.x, dy: t.position.y - n.position.y };
};
/** dx,dy that put `id`'s centre just below `targetId`'s centre (insert after it among siblings). */
const justBelow = (mmId: string, id: string, targetId: string) => {
  const n = node(mmId, id);
  const t = node(mmId, targetId);
  return { dx: t.position.x - n.position.x, dy: t.position.y - n.position.y + 10 };
};
const FAR = { dx: 0, dy: 1100 };

/** Single-node drag the way the canvas does it: preview at the proposed position, then one store commit. */
function dropSingle(mmId: string, id: string, d: { dx: number; dy: number }) {
  const from = posOf(mmId, id);
  const finalPosition = { x: from.x + d.dx, y: from.y + d.dy };
  const preview = computeMindMapDragPreview(doc(mmId), id, finalPosition);
  useProjectStore.getState().commitMindMapNodeDragDrop([mmId], id, preview, finalPosition);
  return { preview, finalPosition };
}
function dropGroup(mmId: string, ids: string[], anchor: string, d: { dx: number; dy: number }) {
  const preview = computeMindMapGroupDragPreview(doc(mmId), ids, anchor, d.dx, d.dy);
  useProjectStore.getState().commitMindMapGroupDragDrop([mmId], ids, anchor, preview, d.dx, d.dy);
  return preview;
}
/** Every node in `movedIds` moved by exactly (dx,dy); every other node is where it was. */
function expectRigid(before: Record<string, { x: number; y: number }>, mmId: string, movedIds: string[], d: { dx: number; dy: number }) {
  const moved = new Set(movedIds);
  for (const n of doc(mmId).nodes) {
    const b = before[n.id];
    if (!b) continue;
    const expected = moved.has(n.id) ? { x: b.x + d.dx, y: b.y + d.dy } : b;
    expect({ id: n.id, ...n.position }).toEqual({ id: n.id, ...expected });
  }
}

describe('#110 Auto Layout OFF: structural drops land exactly where the pointer released', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('single attach: the node (with its subtree) stays under the cursor, nothing else is re-laid out', () => {
    const t = seed(false);
    const before = allPositions(t.mmId);
    const d = toRightOf(t.mmId, t.B, t.A1);
    const { preview, finalPosition } = dropSingle(t.mmId, t.B, d);
    expect(preview.kind).toBe('attach');
    expect(preview.targetNodeId).toBe(t.A1);
    expect(parentOf(t.mmId, t.B)).toBe(t.A1);
    expect(posOf(t.mmId, t.B)).toEqual(finalPosition);
    expectRigid(before, t.mmId, [t.B, t.B1], d);
  });

  it('single re-order: order changes, the node stays under the cursor, siblings do not move', () => {
    const t = seed(false);
    const before = allPositions(t.mmId);
    const d = justBelow(t.mmId, t.B, t.D);
    const { preview, finalPosition } = dropSingle(t.mmId, t.B, d);
    expect(preview.kind).toBe('swap');
    expect(kids(t.mmId, t.root)).toEqual([t.A, t.C, t.D, t.B, t.E]);
    expect(posOf(t.mmId, t.B)).toEqual(finalPosition);
    expectRigid(before, t.mmId, [t.B, t.B1], d);
  });

  it('single detach: Floating at the dropped position, subtree rigid, nothing else moves', () => {
    const t = seed(false);
    const before = allPositions(t.mmId);
    const { preview, finalPosition } = dropSingle(t.mmId, t.B, FAR);
    expect(preview.kind).toBe('detach');
    expect(parentOf(t.mmId, t.B)).toBeNull();
    expect(node(t.mmId, t.B).data.isFloating).toBe(true);
    expect(posOf(t.mmId, t.B)).toEqual(finalPosition);
    expectRigid(before, t.mmId, [t.B, t.B1], FAR);
  });

  it('group attach: every top-level node keeps its place under the cursor, group shape kept, subtrees rigid', () => {
    const t = seed(false);
    const before = allPositions(t.mmId);
    const d = toRightOf(t.mmId, t.B, t.A1);
    const preview = dropGroup(t.mmId, [t.B, t.C], t.B, d);
    expect(preview.kind).toBe('attach');
    expect(parentOf(t.mmId, t.B)).toBe(t.A1);
    expect(parentOf(t.mmId, t.C)).toBe(t.A1);
    expectRigid(before, t.mmId, [t.B, t.B1, t.C], d);
  });

  it('group re-order: one block, nodes under the cursor, siblings stay put', () => {
    const t = seed(false);
    const before = allPositions(t.mmId);
    const d = justBelow(t.mmId, t.B, t.D);
    const preview = dropGroup(t.mmId, [t.B, t.C], t.B, d);
    expect(preview.kind).toBe('swap');
    expect(kids(t.mmId, t.root)).toEqual([t.A, t.D, t.B, t.C, t.E]);
    expectRigid(before, t.mmId, [t.B, t.B1, t.C], d);
  });

  it('group detach: Floating at the dropped position, group keeps its shape', () => {
    const t = seed(false);
    const before = allPositions(t.mmId);
    const preview = dropGroup(t.mmId, [t.B, t.C], t.B, FAR);
    expect(preview.kind).toBe('detach');
    expect(parentOf(t.mmId, t.B)).toBeNull();
    expect(parentOf(t.mmId, t.C)).toBeNull();
    expectRigid(before, t.mmId, [t.B, t.B1, t.C], FAR);
  });

  it('a locked node in the selection neither moves nor changes parent; the rest land under the cursor', () => {
    const t = seed(false);
    useProjectStore.getState().updateMindMapInnerNode([t.mmId], t.C, { locked: true });
    const before = allPositions(t.mmId);
    const d = toRightOf(t.mmId, t.B, t.A1);
    dropGroup(t.mmId, [t.B, t.C], t.B, d);
    expect(parentOf(t.mmId, t.C)).toBe(t.root);
    expectRigid(before, t.mmId, [t.B, t.B1], d);
  });

  it('Summary node follows the nodes after a drop', () => {
    const t = seed(false);
    const sumId = useProjectStore.getState().addMindMapSummary([t.mmId], [t.D, t.E], 'S')!;
    dropSingle(t.mmId, t.D, FAR);
    const d = doc(t.mmId);
    const sum = d.summaries.find((s) => s.id === sumId)!;
    const sb = computeMindMapSummaryBounds(d, sum);
    if (sb) expect(posOf(t.mmId, sum.summaryNodeId!)).toEqual(sb.summaryAnchor);
  });

  it('one structural drop is ONE Undo step (single and group)', () => {
    const t = seed(false);
    const before = JSON.stringify(allPositions(t.mmId));
    useProjectStore.temporal.getState().clear();
    dropSingle(t.mmId, t.B, toRightOf(t.mmId, t.B, t.A1));
    expect(JSON.stringify(allPositions(t.mmId))).not.toBe(before);
    useProjectStore.getState().undo();
    expect(JSON.stringify(allPositions(t.mmId))).toBe(before);
    expect(parentOf(t.mmId, t.B)).toBe(t.root);
    useProjectStore.temporal.getState().clear();
    dropGroup(t.mmId, [t.B, t.C], t.B, FAR);
    useProjectStore.getState().undo();
    expect(JSON.stringify(allPositions(t.mmId))).toBe(before);
  });

  it('preview: shows only the branch change and the target highlight, never a relocated slot', () => {
    const t = seed(false);
    // attach
    const d = toRightOf(t.mmId, t.B, t.A1);
    const from = posOf(t.mmId, t.B);
    const proposed = { x: from.x + d.dx, y: from.y + d.dy };
    const preview = computeMindMapDragPreview(doc(t.mmId), t.B, proposed);
    expect(preview.kind).toBe('attach');
    const slots = getMindMapDragSlotNodes(doc(t.mmId), t.B, preview, proposed);
    expect(slots.map((n) => n.id)).toEqual([t.A1]);
    expect(slots[0].position).toEqual(posOf(t.mmId, t.A1));
    // the live document already carries the new branch edge, with the dragged node under the cursor
    const live = computeMindMapLiveDragDocument(doc(t.mmId), t.B, preview, proposed);
    expect(live.edges.some((e) => e.source === t.A1 && e.target === t.B)).toBe(true);
    expect(live.nodes.find((n) => n.id === t.B)!.position).toEqual(proposed);
    expect(live.nodes.find((n) => n.id === t.C)!.position).toEqual(posOf(t.mmId, t.C));
    // swap: highlights the sibling it will sit next to, not a moved slot
    const sd = justBelow(t.mmId, t.B, t.D);
    const sProposed = { x: from.x + sd.dx, y: from.y + sd.dy };
    const swap = computeMindMapDragPreview(doc(t.mmId), t.B, sProposed);
    expect(swap.kind).toBe('swap');
    const swapSlots = getMindMapDragSlotNodes(doc(t.mmId), t.B, swap, sProposed);
    expect(swapSlots.map((n) => n.id)).toEqual([t.D]);
    expect(swapSlots[0].position).toEqual(posOf(t.mmId, t.D));
    // detach: the live document drops the branch edge, nothing else changes position
    const farProposed = { x: from.x, y: from.y + FAR.dy };
    const det = computeMindMapDragPreview(doc(t.mmId), t.B, farProposed);
    expect(det.kind).toBe('detach');
    const liveDet = computeMindMapLiveDragDocument(doc(t.mmId), t.B, det, farProposed);
    expect(liveDet.edges.some((e) => e.target === t.B && (e.data?.edgeKind ?? 'branch') === 'branch')).toBe(false);
    expect(liveDet.nodes.find((n) => n.id === t.C)!.position).toEqual(posOf(t.mmId, t.C));
  });

  it('group preview: one target highlight at the target node, live doc keeps the group under the cursor', () => {
    const t = seed(false);
    const d = toRightOf(t.mmId, t.B, t.A1);
    const preview = computeMindMapGroupDragPreview(doc(t.mmId), [t.B, t.C], t.B, d.dx, d.dy);
    expect(preview.kind).toBe('attach');
    const slots = getMindMapGroupDragSlotNodes(doc(t.mmId), [t.B, t.C], t.B, preview, d.dx, d.dy);
    expect(slots.map((n) => n.id)).toEqual([t.A1]);
    expect(slots[0].position).toEqual(posOf(t.mmId, t.A1));
    const live = computeMindMapGroupLiveDragDocument(doc(t.mmId), [t.B, t.C], t.B, preview, d.dx, d.dy);
    expect(live.nodes.find((n) => n.id === t.C)!.position).toEqual({
      x: posOf(t.mmId, t.C).x + d.dx,
      y: posOf(t.mmId, t.C).y + d.dy,
    });
  });
});

describe('#110 Auto Layout ON is unchanged by the Auto Layout OFF drop rule', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('attach still re-lays the tree out (the node snaps to its slot, not under the cursor)', () => {
    const t = seed(true);
    const d = toRightOf(t.mmId, t.B, t.A1);
    const { preview, finalPosition } = dropSingle(t.mmId, t.B, d);
    expect(preview.kind).toBe('attach');
    expect(parentOf(t.mmId, t.B)).toBe(t.A1);
    expect(posOf(t.mmId, t.B)).not.toEqual(finalPosition);
  });

  it('the attach preview keeps the committed-slot highlight of the dragged node', () => {
    const t = seed(true);
    const d = toRightOf(t.mmId, t.B, t.A1);
    const from = posOf(t.mmId, t.B);
    const proposed = { x: from.x + d.dx, y: from.y + d.dy };
    const preview = computeMindMapDragPreview(doc(t.mmId), t.B, proposed);
    const slots = getMindMapDragSlotNodes(doc(t.mmId), t.B, preview, proposed);
    expect(slots.map((n) => n.id)).toEqual([t.B]);
    expect(slots[0].position).not.toEqual(proposed);
    const gSlots = getMindMapGroupDragSlotNodes(doc(t.mmId), [t.B, t.C], t.B, preview, d.dx, d.dy);
    expect(gSlots.map((n) => n.id)).toEqual([t.B, t.C]);
  });

  it('group detach still lands Floating at the dropped offset', () => {
    const t = seed(true);
    const bPos = posOf(t.mmId, t.B);
    dropGroup(t.mmId, [t.B, t.C], t.B, FAR);
    expect(posOf(t.mmId, t.B).y).toBe(bPos.y + FAR.dy);
    expect(parentOf(t.mmId, t.B)).toBeNull();
  });
});
