import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { createStandaloneMindMapPayload } from '../src/engine/index.ts';

/**
 * #110: nodes selected together in a MindMap move together on drag.
 * Group semantics: Auto Layout OFF moves every unlocked selected node with its subtree; Auto Layout ON
 * only moves Floating / root nodes (the tree owns the Branch nodes); a plain move never re-parents.
 * Structural group drops (re-parent / re-order / detach) live in mindmapGroupStructure.test.ts.
 */
function seed(autoLayout: boolean) {
  const s = useProjectStore.getState();
  const mmId = s.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
  const root = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
  const c1 = useProjectStore.getState().addMindMapChild([mmId], root, 'C1')!;
  const g1 = useProjectStore.getState().addMindMapChild([mmId], c1, 'G1')!;
  const c2 = useProjectStore.getState().addMindMapChild([mmId], root, 'C2')!;
  const mk = (label: string, x: number, y: number) =>
    useProjectStore.getState().addMindMapInnerNode([mmId], {
      type: 'shape',
      position: { x, y },
      label,
      isFloating: true,
      isMindMapRoot: true,
      isMainRoot: false,
    })!;
  const f1 = mk('F1', 40, 400);
  const fk = useProjectStore.getState().addMindMapChild([mmId], f1, 'FK')!;
  const f2 = mk('F2', 400, 500);
  useProjectStore.getState().setMindMapAutoLayout([mmId], autoLayout);
  return { mmId, root, c1, g1, c2, f1, fk, f2 };
}
const doc = (mmId: string) => useProjectStore.getState().nodes[mmId].data.mindmap!;
const posOf = (mmId: string) =>
  Object.fromEntries(doc(mmId).nodes.map((n) => [n.id, { ...n.position }]));
const edgesOf = (mmId: string) => doc(mmId).edges.map((e) => `${e.source}>${e.target}`).sort();

describe('#110 MindMap group drag', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('Auto Layout OFF: moves every selected node together with its subtree', () => {
    const t = seed(false);
    const before = posOf(t.mmId);
    useProjectStore.getState().moveMindMapNodeGroup([t.mmId], [t.c1, t.c2], 50, 30);
    const after = posOf(t.mmId);
    for (const id of [t.c1, t.g1, t.c2]) {
      expect(after[id]).toEqual({ x: before[id].x + 50, y: before[id].y + 30 });
    }
    for (const id of [t.root, t.f1, t.f2, t.fk]) expect(after[id]).toEqual(before[id]);
  });

  it('an ancestor and its selected descendant move once, not twice', () => {
    const t = seed(false);
    const before = posOf(t.mmId);
    useProjectStore.getState().moveMindMapNodeGroup([t.mmId], [t.c1, t.g1], 20, 10);
    const after = posOf(t.mmId);
    expect(after[t.g1]).toEqual({ x: before[t.g1].x + 20, y: before[t.g1].y + 10 });
    expect(after[t.c1]).toEqual({ x: before[t.c1].x + 20, y: before[t.c1].y + 10 });
  });

  it('locked nodes do not move', () => {
    const t = seed(false);
    useProjectStore.getState().updateMindMapInnerNode([t.mmId], t.c2, { locked: true });
    const before = posOf(t.mmId);
    useProjectStore.getState().moveMindMapNodeGroup([t.mmId], [t.c1, t.c2], 40, 0);
    const after = posOf(t.mmId);
    expect(after[t.c1].x).toBe(before[t.c1].x + 40);
    expect(after[t.c2]).toEqual(before[t.c2]);
  });

  it('Auto Layout ON: Floating nodes move with their subtrees, Branch nodes stay, structure is untouched', () => {
    const t = seed(true);
    const before = posOf(t.mmId);
    const edges = edgesOf(t.mmId);
    useProjectStore.getState().moveMindMapNodeGroup([t.mmId], [t.f1, t.f2, t.c1], 70, -20);
    const after = posOf(t.mmId);
    for (const id of [t.f1, t.fk, t.f2]) {
      expect(after[id]).toEqual({ x: before[id].x + 70, y: before[id].y - 20 });
    }
    for (const id of [t.root, t.c1, t.g1, t.c2]) expect(after[id]).toEqual(before[id]);
    expect(edgesOf(t.mmId)).toEqual(edges);
  });

  it('Auto Layout ON: a plain move of only Branch nodes (no structural drop) leaves them in the tree', () => {
    const t = seed(true);
    const before = posOf(t.mmId);
    useProjectStore.getState().moveMindMapNodeGroup([t.mmId], [t.c1, t.c2], 90, 90);
    expect(posOf(t.mmId)).toEqual(before);
  });

  it('one group drag is ONE Undo step', () => {
    const t = seed(false);
    const before = posOf(t.mmId);
    useProjectStore.temporal.getState().clear();
    useProjectStore.getState().moveMindMapNodeGroup([t.mmId], [t.c1, t.c2], 50, 30);
    expect(posOf(t.mmId)).not.toEqual(before);
    useProjectStore.getState().undo();
    expect(posOf(t.mmId)).toEqual(before);
  });
});
