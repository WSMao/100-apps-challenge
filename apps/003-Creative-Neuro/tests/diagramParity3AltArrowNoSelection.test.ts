/**
 * #94 (c): Alt+Arrow with NOTHING selected behaves the same on the Page and inside a Diagram
 * (Focus or Editing): no node is spawned and the key is left alone (not consumed / not swallowed).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createStandaloneDiagramPayload } from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';

const store = () => useProjectStore.getState();

function press(key: string, extra: Record<string, unknown> = {}) {
  let prevented = false;
  const consumed = handleGlobalKeyDown({
    key,
    altKey: true,
    target: null,
    preventDefault: () => {
      prevented = true;
    },
    ...extra,
  });
  return { consumed, prevented };
}

beforeEach(() => {
  useProjectStore.getState().resetToSeed();
  useProjectStore.temporal.getState().clear();
});

describe('Alt+Arrow with no selection (#94 c)', () => {
  it('Page: nothing selected -> ignored, no node spawned', () => {
    store().setSelectedNodes([]);
    const before = Object.keys(store().nodes).length;
    const r = press('ArrowRight');
    expect(r).toEqual({ consumed: false, prevented: false });
    expect(Object.keys(store().nodes).length).toBe(before);
  });

  it('Diagram Focus: no inner selection -> same as Page (ignored, no inner node spawned)', () => {
    const diagramId = store().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    store().setSelectedNodes([]);
    store().setFocusedDiagramId(diagramId);
    store().setActiveDiagramSelection(null);
    const before = store().nodes[diagramId].data.diagram!.nodes.length;
    const r = press('ArrowRight');
    expect(r).toEqual({ consumed: false, prevented: false });
    expect(store().nodes[diagramId].data.diagram!.nodes.length).toBe(before);
  });

  it('Diagram Editing with an emptied inner selection -> same as Page (ignored)', () => {
    const diagramId = store().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    store().setDiagramMode(diagramId, 'editing');
    store().setSelectedNodes([]);
    store().setActiveDiagramSelection({
      diagramPath: [diagramId],
      nodeIds: [],
      edgeIds: [],
      editingItemId: null,
    });
    const before = Object.keys(store().nodes).length;
    const r = press('ArrowRight');
    expect(r).toEqual({ consumed: false, prevented: false });
    expect(Object.keys(store().nodes).length).toBe(before);
    expect(store().nodes[diagramId].data.diagram!.nodes.length).toBe(0);
  });
});
