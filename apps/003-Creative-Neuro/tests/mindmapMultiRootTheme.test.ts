import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { createStandaloneMindMapPayload } from '../src/engine/index.ts';

describe('Ticket #65: Multiple Root Nodes, Main Center Navigation & Multi-Level Theme', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('supports multiple roots, designates Main root, and Back to Main centers viewport & selects Main', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
    const root1Id = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;

    // Add a second independent Floating Root far away
    const root2Id = store.addMindMapInnerNode([mmId], {
      type: 'shape',
      position: { x: 1400, y: 950 },
      label: 'Second Root',
      isFloating: true,
      isMindMapRoot: true,
    })!;

    let doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.mainRootId).toBe(root1Id);
    expect(doc.nodes.find((n) => n.id === root2Id)?.data.isMindMapRoot).toBe(true);
    expect(doc.nodes.find((n) => n.id === root2Id)?.data.isMainRoot).toBe(false);

    // Designate root2 as Main
    store.setMindMapMainRoot([mmId], root2Id);
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.mainRootId).toBe(root2Id);
    expect(doc.nodes.find((n) => n.id === root2Id)?.data.isMainRoot).toBe(true);
    expect(doc.nodes.find((n) => n.id === root1Id)?.data.isMainRoot).toBe(false);

    // Pan viewport completely away from Main, then invoke Back to Main
    store.setMindMapViewport([mmId], { x: -3000, y: -2500, zoom: 1 });
    store.focusMainRootInMindMap([mmId], 520, 306);

    const state = useProjectStore.getState();
    const afterDoc = state.nodes[mmId].data.mindmap!;
    const mainNode = afterDoc.nodes.find((n) => n.id === root2Id)!;
    const cx = (mainNode.position.x + (mainNode.width ?? 156) / 2) * afterDoc.viewport.zoom + afterDoc.viewport.x;
    const cy = (mainNode.position.y + (mainNode.height ?? 48) / 2) * afterDoc.viewport.zoom + afterDoc.viewport.y;

    expect(Math.abs(cx - 260)).toBeLessThan(2);
    expect(Math.abs(cy - 153)).toBeLessThan(2);
    expect(state.activeMindMapSelection?.nodeIds).toEqual([root2Id]);
  });

  it('applies multi-level Theme across all node types and preserves per-node Style overrides', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
    const rootId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;

    const l2ShapeId = store.addMindMapChild([mmId], rootId, 'Level 2 Shape')!;
    const l3ShapeId = store.addMindMapChild([mmId], l2ShapeId, 'Level 3 Shape')!;
    const l2TextId = store.addMindMapInnerNode([mmId], {
      type: 'text',
      position: { x: 260, y: 240 },
      parentId: rootId,
      label: 'Level 2 Text',
    })!;
    const l2ImgId = store.addMindMapInnerNode([mmId], {
      type: 'image',
      position: { x: 260, y: 340 },
      parentId: rootId,
      label: 'Level 2 Image',
      data: { src: 'https://example.com/a.png' },
    })!;
    const l2DiagramId = store.addMindMapInnerNode([mmId], {
      type: 'diagram',
      position: { x: 520, y: 240 },
      parentId: rootId,
      label: 'Level 2 Diagram',
    })!;
    const l2NestedMmId = store.addMindMapInnerNode([mmId], {
      type: 'mindmap',
      position: { x: 520, y: 500 },
      parentId: rootId,
      label: 'Level 2 Nested Map',
    })!;

    // Override per-node Style on l2ShapeId -> must survive subsequent Theme switches
    store.updateMindMapInnerNode([mmId], l2ShapeId, {
      data: {
        backgroundColor: '#fef08a',
        borderColor: '#ca8a04',
        color: '#713f12',
        mindMapStyleOverrides: ['backgroundColor', 'borderColor', 'color'],
      },
    });

    // Apply custom multi-level Theme
    const customTheme = {
      level1: { backgroundColor: '#0f766e', borderColor: '#115e59', color: '#ffffff', borderWidth: 2 },
      level2: { backgroundColor: '#ccfbf1', borderColor: '#0d9488', color: '#134e4a', borderWidth: 1.5 },
      level3Plus: { backgroundColor: '#f0fdfa', borderColor: '#5eead4', color: '#115e59', borderWidth: 1 },
    };
    store.setMindMapTheme([mmId], customTheme);

    let doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.nodes.find((n) => n.id === rootId)?.data.backgroundColor).toBe('#0f766e');
    expect(doc.nodes.find((n) => n.id === l3ShapeId)?.data.backgroundColor).toBe('#f0fdfa');
    expect(doc.nodes.find((n) => n.id === l3ShapeId)?.data.borderColor).toBe('#5eead4');

    // Theme applies across Text, Image, Diagram, Nested MindMap too
    expect(doc.nodes.find((n) => n.id === l2TextId)?.data.backgroundColor).toBe('#ccfbf1');
    expect(doc.nodes.find((n) => n.id === l2ImgId)?.data.borderColor).toBe('#0d9488');
    expect(doc.nodes.find((n) => n.id === l2DiagramId)?.data.borderColor).toBe('#0d9488');
    expect(doc.nodes.find((n) => n.id === l2NestedMmId)?.data.borderColor).toBe('#0d9488');

    // Per-node Style override on l2ShapeId stays intact!
    const overridden = doc.nodes.find((n) => n.id === l2ShapeId)!;
    expect(overridden.data.backgroundColor).toBe('#fef08a');
    expect(overridden.data.borderColor).toBe('#ca8a04');
    expect(overridden.data.color).toBe('#713f12');

    // Newly added Level 3 node automatically inherits Level 3+ Theme!
    const newL3 = store.addMindMapChild([mmId], l2ShapeId, 'Auto Themed Child')!;
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.nodes.find((n) => n.id === newL3)?.data.backgroundColor).toBe('#f0fdfa');
    expect(doc.nodes.find((n) => n.id === newL3)?.data.color).toBe('#115e59');
  });
});
