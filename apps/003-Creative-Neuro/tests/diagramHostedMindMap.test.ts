/**
 * Ticket #89 follow-ups: a MindMap hosted inside a Diagram must (a) enter Focus and (b) be
 * renamable, without changing how a MindMap on the Page behaves. Tests drive the public seams
 * (`handleGlobalKeyDown`, store actions) and the real container component.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resolveMindMapFocusZIndex } from '../src/components/mindmap/MindMapFocusModal.tsx';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { createStandaloneDiagramPayload, createStandaloneMindMapPayload } from '../src/engine/index.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';

const store = () => useProjectStore.getState();
const press = (key: string) =>
  handleGlobalKeyDown({ key, target: null, preventDefault: () => {} });

function makeDiagramWithMindMap(focus: boolean) {
  const s = store();
  const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
  const mmId = s.addDiagramInnerNode(diagramId, {
    type: 'mindmap',
    position: { x: 20, y: 20 },
  }) as string;
  s.setSelectedNodes([diagramId]);
  if (focus) s.setFocusedDiagramId(diagramId);
  s.setActiveDiagramSelection({
    diagramPath: [diagramId],
    nodeIds: [mmId],
    edgeIds: [],
    editingItemId: null,
    editingInitialValue: null,
  });
  return { diagramId, mmId };
}

describe('MindMap hosted in a Diagram: Focus (#89 bug a)', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('double Enter on the selected MindMap inside a Diagram (Editing) opens MindMap Focus at the Diagram path', () => {
    const { diagramId, mmId } = makeDiagramWithMindMap(false);
    press('Enter');
    expect(store().focusedMindMapId).toBeNull();
    press('Enter');
    expect(store().focusedMindMapId).toBe(mmId);
    expect(store().focusedMindMapPath).toEqual([diagramId, mmId]);
  });

  it('double Enter works inside a Focused Diagram too', () => {
    const { diagramId, mmId } = makeDiagramWithMindMap(true);
    press('Enter');
    press('Enter');
    expect(store().focusedMindMapId).toBe(mmId);
    expect(store().focusedMindMapPath).toEqual([diagramId, mmId]);
  });
});

// The Diagram Focus overlay (`FocusDiagramModal` / `DiagramDocumentFocusWorkspace`) is z-[1000050].
const DIAGRAM_FOCUS_Z = 1000050;

describe('MindMap Focus overlay layering (#89 bug a: root cause = hidden behind Diagram Focus)', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('a MindMap focused from inside a Diagram renders above the Diagram Focus overlay', () => {
    const { diagramId, mmId } = makeDiagramWithMindMap(true);
    expect(resolveMindMapFocusZIndex(store().nodes, [diagramId, mmId])).toBeGreaterThan(DIAGRAM_FOCUS_Z);
  });

  it('a Page MindMap keeps its existing overlay layer (behavior unchanged)', () => {
    const mmId = store().addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
    expect(resolveMindMapFocusZIndex(store().nodes, [mmId])).toBe(1000000);
  });
});

describe('MindMap hosted in a Diagram: rename (#89 bug b)', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  const titleOf = (diagramId: string, mmId: string) =>
    store().nodes[diagramId].data.diagram!.nodes.find((n) => n.id === mmId)!.data;

  it('root cause: the MindMap-document updater cannot reach a node whose parent is a Diagram', () => {
    const { diagramId, mmId } = makeDiagramWithMindMap(false);
    store().updateMindMapInnerNode([diagramId], mmId, { data: { title: 'X', label: 'X' } });
    expect(titleOf(diagramId, mmId).title).not.toBe('X');
  });

  it('setMindMapTitle renames a MindMap whose parent is a Diagram', () => {
    const { diagramId, mmId } = makeDiagramWithMindMap(false);
    store().setMindMapTitle([diagramId, mmId], 'Renamed');
    expect(titleOf(diagramId, mmId).title).toBe('Renamed');
    expect(titleOf(diagramId, mmId).label).toBe('Renamed');
  });

  it('setMindMapTitle renames a MindMap in a nested Diagram', () => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const nestedId = s.addDiagramInnerNode(diagramId, { type: 'diagram', position: { x: 10, y: 10 } }) as string;
    const mmId = s.addDiagramInnerNode([diagramId, nestedId], { type: 'mindmap', position: { x: 10, y: 10 } }) as string;
    store().setMindMapTitle([diagramId, nestedId, mmId], 'Deep');
    const nested = store().nodes[diagramId].data.diagram!.nodes.find((n) => n.id === nestedId)!;
    expect(nested.data.diagram!.nodes.find((n) => n.id === mmId)!.data.title).toBe('Deep');
  });

  it('Page MindMap rename is unchanged (updates the Page node)', () => {
    const s = store();
    const mmId = s.addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
    store().setMindMapTitle([mmId], 'Page Name');
    expect(store().nodes[mmId].data.title).toBe('Page Name');
    expect(store().nodes[mmId].data.label).toBe('Page Name');
  });

  it('a MindMap nested inside a MindMap still renames through the MindMap document', () => {
    const s = store();
    const mmId = s.addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
    const innerId = s.addMindMapInnerNode([mmId], {
      type: 'mindmap',
      position: { x: 40, y: 40 },
      label: 'Inner',
    }) as string;
    store().setMindMapTitle([mmId, innerId], 'Inner Renamed');
    const inner = store().nodes[mmId].data.mindmap!.nodes.find((n) => n.id === innerId)!;
    expect(inner.data.title).toBe('Inner Renamed');
  });
});
