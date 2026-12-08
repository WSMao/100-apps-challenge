import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import {
  createStandaloneMindMapPayload,
  computeMindMapGroupDragPreview,
  computeMindMapBoundaryBounds,
  computeMindMapSummaryBounds,
  getMindMapParentId,
  getMindMapChildrenIds,
} from '../src/engine/index.ts';
import type { MindMapDocument } from '../src/types/index.ts';

/**
 * #110 (extension): a multi-selection dragged as a group mirrors single-node drag structurally:
 * re-parent (attach), re-order as one block (swap), detach to Floating, mixed parents.
 * Tested through the engine preview + the store action (the public seams).
 */
function seed() {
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
  const F = get().addMindMapInnerNode([mmId], {
    type: 'shape',
    position: { x: 40, y: 700 },
    label: 'F',
    isFloating: true,
    isMindMapRoot: true,
    isMainRoot: false,
  })!;
  const FK = get().addMindMapChild([mmId], F, 'FK')!;
  get().setMindMapAutoLayout([mmId], true);
  return { mmId, root, A, A1, B, B1, C, D, E, F, FK };
}
const doc = (mmId: string): MindMapDocument => useProjectStore.getState().nodes[mmId].data.mindmap!;
const node = (mmId: string, id: string) => doc(mmId).nodes.find((n) => n.id === id)!;
const parentOf = (mmId: string, id: string) => getMindMapParentId(doc(mmId), id);
const kids = (mmId: string, id: string) => getMindMapChildrenIds(doc(mmId), id);
const widthOf = (mmId: string, id: string) => node(mmId, id).width ?? 156;
/** dx,dy that put `id`'s box immediately right of `targetId` (left-to-right attach zone). */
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

function drop(t: { mmId: string }, ids: string[], anchor: string, d: { dx: number; dy: number }) {
  const preview = computeMindMapGroupDragPreview(doc(t.mmId), ids, anchor, d.dx, d.dy);
  useProjectStore.getState().commitMindMapGroupDragDrop([t.mmId], ids, anchor, preview, d.dx, d.dy);
  return preview;
}

describe('#110 group drag: structural behaviour', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('re-parent: top-level selected nodes become children of the target, each with its subtree, order preserved', () => {
    const t = seed();
    // C, B and B's own selected child B1 (covered by B) are dragged onto A1
    const d = toRightOf(t.mmId, t.B, t.A1);
    const preview = drop(t, [t.C, t.B, t.B1], t.B, d);
    expect(preview.kind).toBe('attach');
    expect(preview.targetNodeId).toBe(t.A1);
    expect(parentOf(t.mmId, t.B)).toBe(t.A1);
    expect(parentOf(t.mmId, t.C)).toBe(t.A1);
    // B1 travels inside B's subtree, it is not re-parented itself
    expect(parentOf(t.mmId, t.B1)).toBe(t.B);
    // original sibling order (B before C) is kept, even though the selection order was C,B
    expect(kids(t.mmId, t.A1)).toEqual([t.B, t.C]);
    // they left the old parent
    expect(kids(t.mmId, t.root)).toEqual([t.A, t.D, t.E]);
  });

  it('invalid drop: onto a selected node or one of its descendants never re-parents', () => {
    const t = seed();
    const before = JSON.stringify(doc(t.mmId).edges);
    const d = toRightOf(t.mmId, t.C, t.B1);
    const preview = computeMindMapGroupDragPreview(doc(t.mmId), [t.B, t.C], t.C, d.dx, d.dy);
    expect([t.B, t.B1, t.C]).not.toContain(preview.targetNodeId);
    // even a forced attach onto a descendant of a selected node is refused by the store action
    for (const target of [t.B1, t.C]) {
      useProjectStore
        .getState()
        .commitMindMapGroupDragDrop(
          [t.mmId],
          [t.B, t.C],
          t.C,
          { kind: 'attach', draggedNodeId: t.C, targetNodeId: target },
          d.dx,
          d.dy
        );
      expect(JSON.stringify(doc(t.mmId).edges)).toBe(before);
    }
  });

  it('re-order: siblings dragged among siblings are inserted as one contiguous block, order preserved', () => {
    const t = seed();
    const d = justBelow(t.mmId, t.B, t.D);
    const preview = drop(t, [t.C, t.B], t.B, d);
    expect(preview.kind).toBe('swap');
    expect(preview.targetNodeId).toBe(t.D);
    expect(kids(t.mmId, t.root)).toEqual([t.A, t.D, t.B, t.C, t.E]);
    expect(parentOf(t.mmId, t.B)).toBe(t.root);
  });

  it('detach (Auto Layout ON): dropped on empty space, nodes become Floating with subtrees, relative positions kept', () => {
    const t = seed();
    const bPos = node(t.mmId, t.B).position;
    const cPos = node(t.mmId, t.C).position;
    const b1Pos = node(t.mmId, t.B1).position;
    const preview = drop(t, [t.B, t.C], t.B, { dx: 0, dy: 1100 });
    expect(preview.kind).toBe('detach');
    for (const id of [t.B, t.C]) {
      expect(parentOf(t.mmId, id)).toBeNull();
      expect(node(t.mmId, id).data.isFloating).toBe(true);
    }
    expect(parentOf(t.mmId, t.B1)).toBe(t.B);
    const b = node(t.mmId, t.B).position;
    const c = node(t.mmId, t.C).position;
    const b1 = node(t.mmId, t.B1).position;
    expect({ x: c.x - b.x, y: c.y - b.y }).toEqual({ x: cPos.x - bPos.x, y: cPos.y - bPos.y });
    expect({ x: b1.x - b.x, y: b1.y - b.y }).toEqual({ x: b1Pos.x - bPos.x, y: b1Pos.y - bPos.y });
    expect(b.y).toBe(bPos.y + 1100);
    expect(kids(t.mmId, t.root)).toEqual([t.A, t.D, t.E]);
  });

  it('mixed selection (different parents + Floating) detaches the Branch nodes and moves the Floating one', () => {
    const t = seed();
    const fPos = node(t.mmId, t.F).position;
    const preview = drop(t, [t.B, t.A1, t.F], t.B, { dx: 0, dy: 1100 });
    expect(preview.kind).toBe('detach');
    expect(parentOf(t.mmId, t.B)).toBeNull();
    expect(parentOf(t.mmId, t.A1)).toBeNull();
    expect(node(t.mmId, t.A1).data.isFloating).toBe(true);
    expect(node(t.mmId, t.F).position).toEqual({ x: fPos.x, y: fPos.y + 1100 });
    expect(parentOf(t.mmId, t.FK)).toBe(t.F);
  });

  it('mixed selection re-parents every top-level node, including one from another parent and a Floating one', () => {
    const t = seed();
    const d = toRightOf(t.mmId, t.B, t.E);
    const preview = drop(t, [t.B, t.A1, t.F], t.B, d);
    expect(preview.kind).toBe('attach');
    expect(preview.targetNodeId).toBe(t.E);
    for (const id of [t.B, t.A1, t.F]) expect(parentOf(t.mmId, id)).toBe(t.E);
    expect(parentOf(t.mmId, t.FK)).toBe(t.F);
    expect(node(t.mmId, t.F).data.isFloating).toBe(false);
    expect(kids(t.mmId, t.A)).toEqual([]);
  });

  it('locked selected nodes are never moved or re-parented', () => {
    const t = seed();
    useProjectStore.getState().updateMindMapInnerNode([t.mmId], t.C, { locked: true });
    const cPos = node(t.mmId, t.C).position;
    const d = toRightOf(t.mmId, t.B, t.A1);
    drop(t, [t.B, t.C], t.B, d);
    expect(parentOf(t.mmId, t.B)).toBe(t.A1);
    expect(parentOf(t.mmId, t.C)).toBe(t.root);
    expect(node(t.mmId, t.C).position).toEqual(cPos);
  });

  it('one structural group drag is ONE Undo step', () => {
    const t = seed();
    const edges = JSON.stringify(doc(t.mmId).edges);
    useProjectStore.temporal.getState().clear();
    drop(t, [t.B, t.C], t.B, toRightOf(t.mmId, t.B, t.A1));
    expect(JSON.stringify(doc(t.mmId).edges)).not.toBe(edges);
    useProjectStore.getState().undo();
    expect(JSON.stringify(doc(t.mmId).edges)).toBe(edges);
  });

  it('Summary and Boundary follow the nodes that moved (Auto Layout OFF, plain move)', () => {
    const t = seed();
    useProjectStore.getState().setMindMapAutoLayout([t.mmId], false);
    const sumId = useProjectStore.getState().addMindMapSummary([t.mmId], [t.B, t.C], 'S')!;
    const bndId = useProjectStore.getState().addMindMapBoundary([t.mmId], [t.B, t.C], 'Bnd')!;
    const bBefore = computeMindMapBoundaryBounds(
      doc(t.mmId),
      doc(t.mmId).boundaries.find((b) => b.id === bndId)!
    )!;
    // small move: structural preview stays 'none' -> plain translate of the group
    const preview = drop(t, [t.B, t.C], t.B, { dx: 10, dy: 10 });
    expect(preview.kind).toBe('none');
    const d = doc(t.mmId);
    const bAfter = computeMindMapBoundaryBounds(d, d.boundaries.find((b) => b.id === bndId)!)!;
    expect(bAfter.x).toBe(bBefore.x + 10);
    expect(bAfter.y).toBe(bBefore.y + 10);
    const sum = d.summaries.find((s) => s.id === sumId)!;
    const sb = computeMindMapSummaryBounds(d, sum)!;
    expect(node(t.mmId, sum.summaryNodeId!).position).toEqual(sb.summaryAnchor);
  });

  it('Summary node stays in sync after a group is detached', () => {
    const t = seed();
    const sumId = useProjectStore.getState().addMindMapSummary([t.mmId], [t.D, t.E], 'S')!;
    drop(t, [t.B, t.D], t.B, { dx: 0, dy: 1100 });
    const d = doc(t.mmId);
    const sum = d.summaries.find((s) => s.id === sumId)!;
    const sb = computeMindMapSummaryBounds(d, sum);
    if (sb) expect(node(t.mmId, sum.summaryNodeId!).position).toEqual(sb.summaryAnchor);
  });
});
