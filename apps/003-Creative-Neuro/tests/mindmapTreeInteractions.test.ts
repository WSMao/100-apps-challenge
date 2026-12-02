import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import {
  createStandaloneMindMapPayload,
  buildMindMapEdgePath,
} from '../src/engine/index.ts';
import {
  shouldMindMapViewportSyncInlineEdit,
  computeMindMapActionBarPosition,
} from '../src/components/mindmap/MindMapViewportCanvas.tsx';

describe('Ticket #64 UI/Store: MindMap Keyboard Shortcuts, Collapse, Layout Inheritance & Auto Layout Toggle', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('creates child with Tab, sibling with Enter, enters append-edit on Space, navigates with Arrow keys, and exits edit with Esc', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
    const mainId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;

    store.setSelectedNodes([mmId]);
    store.setActiveMindMapSelection({
      mindmapPath: [mmId],
      nodeIds: [mainId],
      edgeIds: [],
      summaryIds: [],
      boundaryIds: [],
      editingItemId: null,
    });

    // Tab -> adds child under Main and selects child
    expect(handleGlobalKeyDown({ key: 'Tab', preventDefault: () => {} })).toBe(true);
    let doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.nodes.length).toBe(2);
    const child1Id = useProjectStore.getState().activeMindMapSelection!.nodeIds[0];
    expect(child1Id).not.toBe(mainId);
    expect(
      doc.edges.some(
        (e) => e.source === mainId && e.target === child1Id && e.data?.edgeKind === 'branch'
      )
    ).toBe(true);

    // Single Enter on inner child -> adds sibling sharing Main (NOT Focus Mode!)
    expect(handleGlobalKeyDown({ key: 'Enter', preventDefault: () => {} })).toBe(true);
    expect(useProjectStore.getState().focusedMindMapId).toBeNull();
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.nodes.length).toBe(3);
    const child2Id = useProjectStore.getState().activeMindMapSelection!.nodeIds[0];
    expect(child2Id).not.toBe(child1Id);
    expect(
      doc.edges.some(
        (e) => e.source === mainId && e.target === child2Id && e.data?.edgeKind === 'branch'
      )
    ).toBe(true);

    // ArrowLeft from child -> navigates back to parent Main; ArrowRight -> goes to child
    expect(handleGlobalKeyDown({ key: 'ArrowLeft', preventDefault: () => {} })).toBe(true);
    expect(useProjectStore.getState().activeMindMapSelection!.nodeIds).toEqual([mainId]);

    expect(handleGlobalKeyDown({ key: 'ArrowRight', preventDefault: () => {} })).toBe(true);
    expect([child1Id, child2Id]).toContain(
      useProjectStore.getState().activeMindMapSelection!.nodeIds[0]
    );

    // Space -> enters inline editing preserving text (editingItemId set)
    expect(handleGlobalKeyDown({ key: ' ', preventDefault: () => {} })).toBe(true);
    expect(useProjectStore.getState().activeMindMapSelection!.editingItemId).toBeTruthy();
    expect(useProjectStore.getState().activeMindMapSelection!.editingInitialValue).toBe(' ');

    // Esc -> exits editing item without clearing selection or entering/leaving Page unexpectedly
    expect(handleGlobalKeyDown({ key: 'Escape', preventDefault: () => {} })).toBe(true);
    expect(useProjectStore.getState().activeMindMapSelection!.editingItemId).toBeNull();
    expect(useProjectStore.getState().activeMindMapSelection!.editingInitialValue).toBeNull();
  });

  it('toggles Auto Layout and inherits per-node Layout changes across descendants via store actions', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
    const mainId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;

    const aId = store.addMindMapInnerNode([mmId], {
      type: 'shape',
      position: { x: 300, y: 120 },
      parentId: mainId,
      label: 'A',
    })!;
    const a1Id = store.addMindMapInnerNode([mmId], {
      type: 'shape',
      position: { x: 500, y: 120 },
      parentId: aId,
      label: 'A1',
    })!;

    store.setMindMapNodeLayout([mmId], aId, 'top-to-bottom');
    let doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const nodeA = doc.nodes.find((n) => n.id === aId)!;
    const nodeA1 = doc.nodes.find((n) => n.id === a1Id)!;
    expect(nodeA.data.mindMapLayout).toBe('top-to-bottom');
    expect(nodeA1.data.mindMapLayout).toBe('top-to-bottom');
    expect(nodeA1.position.y).toBeGreaterThan(nodeA.position.y);

    // Collapse / Expand via store action
    store.toggleMindMapNodeCollapse([mmId], aId);
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.nodes.find((n) => n.id === a1Id)?.hidden).toBe(true);

    store.toggleMindMapNodeCollapse([mmId], aId);
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.nodes.find((n) => n.id === a1Id)?.hidden).toBe(false);

    // Toggle Auto Layout OFF & verify manual moves are NOT overwritten
    store.setMindMapAutoLayout([mmId], false);
    expect(useProjectStore.getState().nodes[mmId].data.mindmap!.autoLayout).toBe(false);
    store.updateMindMapInnerNode([mmId], a1Id, { position: { x: 999, y: 777 } });
    expect(
      useProjectStore.getState().nodes[mmId].data.mindmap!.nodes.find((n) => n.id === a1Id)!.position
    ).toEqual({ x: 999, y: 777 });
  });

  it('nudges inner MindMap nodes on Cmd+Arrow without moving outer Page container, supports Direct Type-to-Edit, and handles Focus Mode fallback', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 100, y: 120 }, false));
    const mainId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
    const c1 = store.addMindMapChild([mmId], mainId, 'Child 1')!;

    store.setSelectedNodes([mmId]);
    store.setActiveMindMapSelection({
      mindmapPath: [mmId],
      nodeIds: [c1],
      edgeIds: [],
      summaryIds: [],
      boundaryIds: [],
      editingItemId: null,
    });

    const outerPosBefore = { ...useProjectStore.getState().nodes[mmId].position };
    const innerPosBefore = {
      ...useProjectStore.getState().nodes[mmId].data.mindmap!.nodes.find((n) => n.id === c1)!.position,
    };

    // Cmd + Shift + ArrowRight nudges inner node +10px without moving outer container!
    expect(
      handleGlobalKeyDown({
        key: 'ArrowRight',
        metaKey: true,
        shiftKey: true,
        preventDefault: () => {},
      })
    ).toBe(true);
    expect(useProjectStore.getState().nodes[mmId].position).toEqual(outerPosBefore);
    expect(
      useProjectStore.getState().nodes[mmId].data.mindmap!.nodes.find((n) => n.id === c1)!.position
    ).toEqual({ x: innerPosBefore.x + 10, y: innerPosBefore.y });

    // Direct Type-to-Edit: typing printable char 'z' starts inline edit with editingInitialValue = 'z'
    expect(handleGlobalKeyDown({ key: 'z', preventDefault: () => {} })).toBe(true);
    expect(useProjectStore.getState().activeMindMapSelection!.editingItemId).toBe(c1);
    expect(useProjectStore.getState().activeMindMapSelection!.editingInitialValue).toBe('z');

    // Focus Mode opened with NO inner node selected: Cmd+Arrow must NOT nudge outer container; Tab falls back to mainRootId!
    store.setActiveMindMapSelection(null);
    store.setFocusedMindMapId(mmId, [mmId]);
    expect(
      handleGlobalKeyDown({
        key: 'ArrowDown',
        metaKey: true,
        preventDefault: () => {},
      })
    ).toBe(false);
    expect(useProjectStore.getState().nodes[mmId].position).toEqual(outerPosBefore);

    expect(handleGlobalKeyDown({ key: 'Tab', preventDefault: () => {} })).toBe(true);
    expect(useProjectStore.getState().nodes[mmId].data.mindmap!.nodes.length).toBe(3);
  });

  it('ignores F2 and Shift+Enter when standalone mindmap, diagram, or image container is selected on Page', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
    store.setSelectedNodes([mmId]);
    store.setActiveMindMapSelection(null);

    expect(handleGlobalKeyDown({ key: 'F2', preventDefault: () => {} })).toBe(false);
    expect(useProjectStore.getState().editingNodeId).toBeNull();

    expect(handleGlobalKeyDown({ key: 'Enter', shiftKey: true, preventDefault: () => {} })).toBe(false);
    expect(useProjectStore.getState().editingNodeId).toBeNull();
  });

  it('ignores Direct Type-to-Edit on image, diagram, and mindmap Page containers', () => {
    const store = useProjectStore.getState();
    const imgId = store.addNode({
      type: 'image',
      position: { x: 120, y: 120 },
      width: 240,
      height: 160,
      data: { label: 'Image Node', imageUrl: 'data:image/png;base64,iVBORw0KGgo=' },
    });
    store.setSelectedNodes([imgId]);
    store.setActiveMindMapSelection(null);

    expect(handleGlobalKeyDown({ key: ' ', preventDefault: () => {} })).toBe(false);
    expect(useProjectStore.getState().editingNodeId).toBeNull();

    expect(handleGlobalKeyDown({ key: 'a', preventDefault: () => {} })).toBe(false);
    expect(useProjectStore.getState().editingNodeId).toBeNull();
  });

  it('isolates nested MindMap focus selection from parent MindMap and preserves activeMindMapSelection behind nested Diagram Focus', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
    const mainId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
    const nestedId = store.addMindMapInnerNode([mmId], {
      type: 'mindmap',
      position: { x: 360, y: 120 },
      width: 280,
      height: 165,
      label: 'Nested Map',
    })!;
    const diagId = store.addMindMapInnerNode([mmId], {
      type: 'diagram',
      position: { x: 360, y: 320 },
      width: 260,
      height: 160,
      label: 'Nested Flow',
    })!;

    // Selecting nestedId in parent MindMap and opening Focus Mode on nestedId clears stale parent selection
    store.setActiveMindMapSelection({
      mindmapPath: [mmId],
      nodeIds: [nestedId],
      edgeIds: [],
      summaryIds: [],
      boundaryIds: [],
      editingItemId: null,
    });
    store.setFocusedMindMapId(nestedId, [mmId, nestedId]);
    expect(useProjectStore.getState().activeMindMapSelection).toBeNull();

    // Even if a stale [mmId] selection somehow lingers while focused on [mmId, nestedId], Delete must NOT delete nestedId from parent,
    // and Tab must add a child inside nestedId rather than parent mmId.
    useProjectStore.setState((state) => {
      state.activeMindMapSelection = {
        mindmapPath: [mmId],
        nodeIds: [nestedId],
        edgeIds: [],
        summaryIds: [],
        boundaryIds: [],
        editingItemId: null,
        editingInitialValue: null,
      };
    });
    const parentCountBefore = useProjectStore.getState().nodes[mmId].data.mindmap!.nodes.length;
    handleGlobalKeyDown({ key: 'Delete', preventDefault: () => {} });
    expect(
      useProjectStore.getState().nodes[mmId].data.mindmap!.nodes.some((n) => n.id === nestedId)
    ).toBe(true);

    expect(handleGlobalKeyDown({ key: 'Tab', preventDefault: () => {} })).toBe(true);
    const parentDocAfter = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(parentDocAfter.nodes.length).toBe(parentCountBefore);
    const nestedDocAfter = parentDocAfter.nodes.find((n) => n.id === nestedId)!.data.mindmap!;
    expect(nestedDocAfter.nodes.length).toBe(2);
    expect(useProjectStore.getState().activeMindMapSelection?.mindmapPath).toEqual([mmId, nestedId]);

    // Opening nested Diagram Focus from parent MindMap keeps activeMindMapSelection intact on Esc
    store.setFocusedMindMapId(null);
    store.setActiveMindMapSelection({
      mindmapPath: [mmId],
      nodeIds: [diagId],
      edgeIds: [],
      summaryIds: [],
      boundaryIds: [],
      editingItemId: null,
    });
    store.setFocusedNestedDiagramTarget({ mindmapPath: [mmId], nodeId: diagId });
    expect(handleGlobalKeyDown({ key: 'Escape', preventDefault: () => {} })).toBe(false);
    expect(useProjectStore.getState().activeMindMapSelection?.nodeIds).toEqual([diagId]);
    expect(useProjectStore.getState().activeMindMapSelection?.mindmapPath).toEqual([mmId]);

    // Sanity check mainId still exists
    expect(parentDocAfter.nodes.some((n) => n.id === mainId)).toBe(true);
  });

  it('clears outer Page MindMap selection when selecting an inner node in Editing Mode so plain Arrow keys never move the outer MindMap', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 100, y: 120 }, false));
    const mainId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
    const childId = store.addMindMapChild([mmId], mainId, 'Child')!;

    // Simulate outer MindMap selected on Page, then user selects an inner node in Direct Editing
    store.setSelectedNodes([mmId]);
    expect(useProjectStore.getState().selectedNodeIds).toEqual([mmId]);

    store.setActiveMindMapSelection({
      mindmapPath: [mmId],
      nodeIds: [childId],
      edgeIds: [],
      summaryIds: [],
      boundaryIds: [],
      editingItemId: null,
    });

    // Outer Page MindMapNode must be deselected while activeMindMapSelection holds the inner node
    expect(useProjectStore.getState().selectedNodeIds).toEqual([]);
    expect(useProjectStore.getState().activeMindMapSelection?.nodeIds).toEqual([childId]);

    const outerPosBefore = { ...useProjectStore.getState().nodes[mmId].position };
    let stopCalled = false;
    expect(
      handleGlobalKeyDown({
        key: 'ArrowLeft',
        preventDefault: () => {},
        stopPropagation: () => {
          stopCalled = true;
        },
      } as unknown as KeyboardEvent)
    ).toBe(true);
    expect(stopCalled).toBe(true);
    expect(useProjectStore.getState().selectedNodeIds).toEqual([]);
    expect(useProjectStore.getState().nodes[mmId].position).toEqual(outerPosBefore);
    expect(useProjectStore.getState().activeMindMapSelection?.nodeIds).toEqual([mainId]);
  });

  it('suppresses background Page MindMap inline edit sync when MindMapFocusModal is open so Focus input never loses focus on blur', () => {
    expect(shouldMindMapViewportSyncInlineEdit(false, null)).toBe(true);
    expect(shouldMindMapViewportSyncInlineEdit(false, 'mm-1')).toBe(false);
    expect(shouldMindMapViewportSyncInlineEdit(true, 'mm-1')).toBe(true);
  });

  it('re-layouts neighboring child and sibling nodes when resizing a node with autoLayout ON, and preserves positions when autoLayout is OFF', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 100, y: 120 }, false));
    const mainId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
    const child1 = store.addMindMapChild([mmId], mainId, 'Child 1')!;
    const child2 = store.addMindMapChild([mmId], mainId, 'Child 2')!;
    const grandChild = store.addMindMapChild([mmId], child1, 'Grandchild')!;

    const beforeDoc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const gcBeforeX = beforeDoc.nodes.find((n) => n.id === grandChild)!.position.x;
    const c2BeforeY = beforeDoc.nodes.find((n) => n.id === child2)!.position.y;

    // Resize child1 larger while autoLayout is ON
    store.updateMindMapInnerNode([mmId], child1, {
      position: { x: 0, y: 0 },
      width: 320,
      height: 180,
    });

    const afterDoc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const c1After = afterDoc.nodes.find((n) => n.id === child1)!;
    const gcAfter = afterDoc.nodes.find((n) => n.id === grandChild)!;
    const c2After = afterDoc.nodes.find((n) => n.id === child2)!;

    expect(gcAfter.position.x).toBeGreaterThan(gcBeforeX);
    expect(gcAfter.position.x).toBeGreaterThanOrEqual(c1After.position.x + 320);
    expect(c2After.position.y).toBeGreaterThan(c2BeforeY);
    expect(c2After.position.y).toBeGreaterThanOrEqual(c1After.position.y + 180);

    // When autoLayout is OFF, resizing child1 must not move grandChild or child2
    store.setMindMapAutoLayout([mmId], false);
    const gcOffBefore = { ...gcAfter.position };
    const c2OffBefore = { ...c2After.position };

    store.updateMindMapInnerNode([mmId], child1, {
      width: 140,
      height: 48,
    });

    const offDoc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(offDoc.nodes.find((n) => n.id === grandChild)!.position).toEqual(gcOffBefore);
    expect(offDoc.nodes.find((n) => n.id === child2)!.position).toEqual(c2OffBefore);
  });

  it('treats data-mindmap-ime-proxy="true" inputs as non-blocking for MindMap shortcuts so IME proxy input stays focused without eating the first Pinyin key', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 100, y: 120 }, false));
    const mainId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
    const childId = store.addMindMapChild([mmId], mainId, 'Child')!;

    store.setActiveMindMapSelection({
      mindmapPath: [mmId],
      nodeIds: [childId],
      edgeIds: [],
      summaryIds: [],
      boundaryIds: [],
      editingItemId: null,
    });

    const prevHTMLElement = (globalThis as any).HTMLElement;
    class MockHTMLElement {
      tagName = 'INPUT';
      isContentEditable = false;
      private attrs: Record<string, string> = {};
      setAttribute(k: string, v: string) {
        this.attrs[k] = v;
      }
      getAttribute(k: string) {
        return this.attrs[k] ?? null;
      }
      closest() {
        return null;
      }
    }
    (globalThis as any).HTMLElement = MockHTMLElement;
    try {
      const proxyInput = new MockHTMLElement();
      proxyInput.setAttribute('data-mindmap-ime-proxy', 'true');

      // Printable char on proxy input triggers Direct Type-to-Edit
      expect(
        handleGlobalKeyDown({
          key: 'a',
          target: proxyInput,
          preventDefault: () => {},
          stopPropagation: () => {},
        } as unknown as KeyboardEvent)
      ).toBe(true);
      expect(useProjectStore.getState().activeMindMapSelection?.editingItemId).toBe(childId);
      expect(useProjectStore.getState().activeMindMapSelection?.editingInitialValue).toBe('a');

      // Normal input without data-mindmap-ime-proxy must NOT be hijacked
      const normalInput = new MockHTMLElement();
      store.setActiveMindMapSelection({
        mindmapPath: [mmId],
        nodeIds: [childId],
        edgeIds: [],
        summaryIds: [],
        boundaryIds: [],
        editingItemId: null,
      });
      expect(
        handleGlobalKeyDown({
          key: 'a',
          target: normalInput,
          preventDefault: () => {},
          stopPropagation: () => {},
        } as unknown as KeyboardEvent)
      ).toBe(false);
      expect(useProjectStore.getState().activeMindMapSelection?.editingItemId).toBeNull();
    } finally {
      (globalThis as any).HTMLElement = prevHTMLElement;
    }
  });

  it('computes MindMap Floating Action Bar position above the selected node / multi-selection bbox and clamps within viewport', () => {
    const pos = computeMindMapActionBarPosition(
      { worldX: 300, worldY: 200 },
      { x: 50, y: 40, zoom: 1.5 },
      { width: 1000, height: 700 }
    );
    // screenX = 300 * 1.5 + 50 = 500; screenY = 200 * 1.5 + 40 = 340 -> top = 340 - 46 = 294
    expect(pos.left).toBe(500);
    expect(pos.top).toBe(294);

    // Clamps to top >= 8 and left within [120, width - 120]
    const clamped = computeMindMapActionBarPosition(
      { worldX: -200, worldY: -100 },
      { x: 0, y: 0, zoom: 1 },
      { width: 800, height: 600 }
    );
    expect(clamped.top).toBe(8);
    expect(clamped.left).toBe(120);
  });

  it('aligns and distributes MindMap nodes when Auto Layout is OFF, and only aligns Floating/Root nodes without breaking trees when Auto Layout is ON', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 100, y: 100 }, false));
    const mainId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
    const childId = store.addMindMapChild([mmId], mainId, 'Main Child')!;
    const float1 = store.addMindMapInnerNode([mmId], { position: { x: 600, y: 320 }, label: 'Float 1' })!;
    const float1Child = store.addMindMapChild([mmId], float1, 'Float 1 Child')!;
    const float2 = store.addMindMapInnerNode([mmId], { position: { x: 300, y: 420 }, label: 'Float 2' })!;

    // 1. Auto Layout ON + selecting only child + main (fewer than 2 roots) => no-op
    const docBeforeNoop = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const childPosBefore = { ...docBeforeNoop.nodes.find((n) => n.id === childId)!.position };
    store.alignMindMapNodes([mmId], [mainId, childId], 'align-left');
    const docAfterNoop = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(docAfterNoop.nodes.find((n) => n.id === childId)!.position).toEqual(childPosBefore);

    // 2. Auto Layout ON + selecting 2 Floating roots => aligns float1 & float2 (and moves float1Child subtree along!)
    const f1ChildBeforeX = docAfterNoop.nodes.find((n) => n.id === float1Child)!.position.x;
    store.alignMindMapNodes([mmId], [float1, float2], 'align-left');
    const docAfterRootAlign = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const f1After = docAfterRootAlign.nodes.find((n) => n.id === float1)!;
    const f2After = docAfterRootAlign.nodes.find((n) => n.id === float2)!;
    const f1ChildAfter = docAfterRootAlign.nodes.find((n) => n.id === float1Child)!;
    // align-left aligns to minX (300), so float1 moves from 600 -> 300
    expect(f1After.position.x).toBe(300);
    expect(f2After.position.x).toBe(300);
    // float1Child shifts left by 300 along with float1 under Auto Layout
    expect(f1ChildAfter.position.x).toBe(f1ChildBeforeX - 300);

    // 3. Auto Layout OFF + selecting 3 nodes => distribute-v works on all unlocked nodes
    store.setMindMapAutoLayout([mmId], false);
    store.updateMindMapInnerNode([mmId], mainId, { position: { x: 100, y: 100 }, height: 48 });
    store.updateMindMapInnerNode([mmId], float1, { position: { x: 100, y: 200 }, height: 48 });
    store.updateMindMapInnerNode([mmId], float2, { position: { x: 100, y: 400 }, height: 48 });
    store.alignMindMapNodes([mmId], [mainId, float1, float2], 'distribute-v');
    const docAfterDist = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(docAfterDist.nodes.find((n) => n.id === float1)!.position.y).toBe(250);
  });

  it('routes perpendicular smoothstep MindMap Connectors as a single-turn L-bend (matching Page) and persists arrow/line styles', () => {
    const src = {
      id: 's',
      type: 'shape' as const,
      position: { x: 100, y: 100 },
      width: 100,
      height: 50,
      data: { label: 'S' },
    };
    const tgt = {
      id: 't',
      type: 'shape' as const,
      position: { x: 300, y: 260 },
      width: 100,
      height: 50,
      data: { label: 'T' },
    };
    const geom = buildMindMapEdgePath(src, tgt, 'smoothstep', {
      isBranch: false,
      sourceHandle: 'right',
      targetHandle: 'top',
    });
    // Single-turn L-bend: goes right to x=350 (target top center) and down to y=260 — at most 2 L commands, never a 3-segment staircase at mx=250
    const lMatches = geom.pathD.match(/\bL\b/g) || [];
    expect(lMatches.length).toBeLessThanOrEqual(2);
    expect(geom.pathD).not.toContain('L 250 ');

    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
    const mainId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
    const c1 = store.addMindMapChild([mmId], mainId, 'C1')!;
    const c2 = store.addMindMapChild([mmId], mainId, 'C2')!;
    const edgeId = store.addMindMapConnector([mmId], { source: c1, target: c2 })!;

    store.updateMindMapInnerEdge([mmId], edgeId, {
      data: {
        arrowStart: true,
        arrowEnd: false,
        lineStyle: 'dashed',
        strokeWidth: 4,
        color: '#06b6d4',
      },
    });
    const edge = useProjectStore
      .getState()
      .nodes[mmId].data.mindmap!.edges.find((e) => e.id === edgeId)!;
    expect(edge.data?.arrowStart).toBe(true);
    expect(edge.data?.arrowEnd).toBe(false);
    expect(edge.data?.lineStyle).toBe('dashed');
    expect(edge.data?.strokeWidth).toBe(4);
    expect(edge.data?.color).toBe('#06b6d4');
  });

  it('routes MindMap smoothstep Connectors with perpendicular entry/exit stubs (0-bend straight, 3-bend same-side, 4-bend reverse) and avoids obstacles', () => {
    const src = {
      id: 's',
      type: 'shape' as const,
      position: { x: 100, y: 100 },
      width: 100,
      height: 50,
      data: { label: 'S' },
    };
    // 1. Same-side right -> right where target is bottom-left => C-shape with 2 bends (3 segments): exits right and enters horizontally from right
    const tgtBottomLeft = {
      id: 't1',
      type: 'shape' as const,
      position: { x: 20, y: 240 },
      width: 100,
      height: 50,
      data: { label: 'T1' },
    };
    const sameSideGeom = buildMindMapEdgePath(src, tgtBottomLeft, 'smoothstep', {
      isBranch: false,
      sourceHandle: 'right',
      targetHandle: 'right',
    });
    const qCountSameSide = (sameSideGeom.pathD.match(/\bQ\b/g) || []).length;
    expect(qCountSameSide).toBe(2);

    // 2. Straight aligned right -> left => 0 bends
    const tgtAligned = {
      id: 't2',
      type: 'shape' as const,
      position: { x: 300, y: 100 },
      width: 100,
      height: 50,
      data: { label: 'T2' },
    };
    const straightGeom = buildMindMapEdgePath(src, tgtAligned, 'smoothstep', {
      isBranch: false,
      sourceHandle: 'right',
      targetHandle: 'left',
    });
    expect(straightGeom.pathD).toBe('M 200 125 L 300 125');

    // 3. Reverse perpendicular right -> bottom where target is bottom-left => wraps around with 3 or 4 bends
    const revPerpGeom = buildMindMapEdgePath(src, tgtBottomLeft, 'smoothstep', {
      isBranch: false,
      sourceHandle: 'right',
      targetHandle: 'bottom',
    });
    const qCountRev = (revPerpGeom.pathD.match(/\bQ\b/g) || []).length;
    expect(qCountRev).toBeGreaterThanOrEqual(3);

    // 4. Thick strokeWidth (4px) scales STUB (> 34px arrowhead) so right -> right extends past x = 200 + 34 = 234
    const thickGeom = buildMindMapEdgePath(src, tgtBottomLeft, 'smoothstep', {
      isBranch: false,
      sourceHandle: 'right',
      targetHandle: 'right',
      strokeWidth: 4,
    });
    const xMatches = Array.from(thickGeom.pathD.matchAll(/[MLQ]\s*(-?\d+(?:\.\d+)?)\s+/g)).map((m) => Number(m[1]));
    expect(Math.max(...xMatches)).toBeGreaterThanOrEqual(240);
  });

  it('allows MindMap Connector self-loops on same node handles with collision-free orthogonal bends', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
    const rootId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;

    const edgeSameSide = store.addMindMapConnector([mmId], {
      source: rootId,
      target: rootId,
      sourceHandle: 'right',
      targetHandle: 'right',
      routingType: 'smoothstep',
    });
    expect(edgeSameSide).toBeTruthy();

    const edgeAdjacent = store.addMindMapConnector([mmId], {
      source: rootId,
      target: rootId,
      sourceHandle: 'right',
      targetHandle: 'top',
      routingType: 'smoothstep',
    });
    expect(edgeAdjacent).toBeTruthy();

    const selfNode = {
      id: rootId,
      type: 'shape' as const,
      position: { x: 100, y: 100 },
      width: 120,
      height: 50,
      data: { label: 'Self' },
    };

    // Same-side self-loop (right -> right): 2-bend loop outside right edge (x >= 220) with distinct start/end Y
    const sameSideGeom = buildMindMapEdgePath(selfNode, selfNode, 'smoothstep', {
      isBranch: false,
      sourceHandle: 'right',
      targetHandle: 'right',
    });
    const sameBends = (sameSideGeom.pathD.match(/\bQ\b/g) || []).length;
    expect(sameBends).toBe(2);

    // Adjacent-side self-loop (right -> top): 3-bend loop around top-right corner
    const adjGeom = buildMindMapEdgePath(selfNode, selfNode, 'smoothstep', {
      isBranch: false,
      sourceHandle: 'right',
      targetHandle: 'top',
    });
    const adjBends = (adjGeom.pathD.match(/\bQ\b/g) || []).length;
    expect(adjBends).toBe(3);

    // Opposite-side self-loop (right -> left): 4-bend loop around top or bottom
    const oppGeom = buildMindMapEdgePath(selfNode, selfNode, 'smoothstep', {
      isBranch: false,
      sourceHandle: 'right',
      targetHandle: 'left',
    });
    const oppBends = (oppGeom.pathD.match(/\bQ\b/g) || []).length;
    expect(oppBends).toBe(4);
  });
});
