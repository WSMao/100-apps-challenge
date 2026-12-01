import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import {
  createStandaloneMindMapPayload,
  computeMindMapViewportForFit,
  computeMindMapWheelViewport,
  computeMindMapMarqueeSelection,
  createDefaultMindMapDocument,
  addNodeToMindMapDocument,
  addConnectorToMindMapDocument,
  addMindMapChildNode,
  toggleNodeCollapseInMindMapDocument,
  addBoundaryToMindMapDocument,
} from '../src/engine/index.ts';
import {
  resolveMindMapSurfaceStyle,
  createMindMapRightClickState,
  handleMindMapRightMouseDown,
  handleMindMapRightMouseMove,
  handleMindMapContextMenuEvent,
  handleMindMapRightMouseUp,
  getMindMapViewportContextMenuItems,
  resolveMindMapBackgroundLeftMouseAction,
} from '../src/components/mindmap/MindMapViewportCanvas.tsx';
import { handleFocusMindMapKeyDown } from '../src/components/mindmap/MindMapFocusModal.tsx';
import { isNodeTypeSelectable } from '../src/components/canvas/Canvas.tsx';

describe('Ticket #62: Standalone MindMap Container, Viewport Zoom/Scroll & Reading/Direct/Focus Modes', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('creates a standalone MindMap Canvas Object with a default Main root node and remembers lastCreatedNodeType', () => {
    const store = useProjectStore.getState();
    const payload = createStandaloneMindMapPayload({ x: 180, y: 140 }, false);

    expect(payload.type).toBe('mindmap');
    expect(payload.data.mindmap).toBeDefined();
    expect(payload.data.mindmap?.mainRootId).toBeTruthy();
    const mainRoot = payload.data.mindmap?.nodes.find(
      (n) => n.id === payload.data.mindmap?.mainRootId
    );
    expect(mainRoot).toBeDefined();
    expect(mainRoot?.data.isMindMapRoot).toBe(true);
    expect(payload.data.mindmap?.autoLayout).toBe(true);
    expect(payload.data.mindmap?.defaultLayout).toBe('left-to-right');

    const id = store.addNode(payload);
    expect(useProjectStore.getState().nodes[id].type).toBe('mindmap');
    expect(useProjectStore.getState().lastCreatedNodeType).toBe('mindmap');

    const spawnedId = useProjectStore.getState().spawnNodeForLastCreatedType({ x: 700, y: 400 });
    const spawned = useProjectStore.getState().nodes[spawnedId];
    expect(spawned.type).toBe('mindmap');
    expect(spawned.data.mindmap?.mainRootId).toBeTruthy();
  });

  it('decouples outer frame resize from internal viewport zoom and supports Fit scaling', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 100, y: 100 }, false));

    const initialZoom = useProjectStore.getState().nodes[mmId].data.mindmap!.viewport.zoom;
    expect(initialZoom).toBe(1);

    // Resize outer frame via ResizeHandles / commit without mutating internal viewport zoom
    store.onNodesChange([
      {
        id: mmId,
        type: 'dimensions',
        resizing: true,
        dimensions: { width: 820, height: 540 },
      },
    ]);
    useProjectStore.setState((s) => {
      s.isResizing = false;
      const target = s.nodes[mmId];
      if (target) {
        target.width = 820;
        target.height = 540;
      }
    });

    const resizedNode = useProjectStore.getState().nodes[mmId];
    expect(resizedNode.width).toBe(820);
    expect(resizedNode.height).toBe(540);
    expect(resizedNode.data.mindmap!.viewport.zoom).toBe(initialZoom);

    // Fit viewport calculates scaled zoom & offset to fit internal nodes inside the frame
    const nodes = [
      { id: 'r1', type: 'shape' as const, position: { x: 0, y: 0 }, width: 160, height: 60, data: { label: 'Main' } },
      { id: 'c1', type: 'shape' as const, position: { x: 900, y: 600 }, width: 160, height: 60, data: { label: 'Far' } },
    ];
    const fitVp = computeMindMapViewportForFit(nodes, 400, 300, 24);
    expect(fitVp.zoom).toBeLessThan(1);
    expect(fitVp.zoom).toBeGreaterThan(0.1);
    // Top-left and bottom-right should fit inside 400x300
    expect(0 * fitVp.zoom + fitVp.x).toBeGreaterThanOrEqual(0);
    expect(1060 * fitVp.zoom + fitVp.x).toBeLessThanOrEqual(400.5);
    expect(660 * fitVp.zoom + fitVp.y).toBeLessThanOrEqual(300.5);
  });

  it('handles side-wheel zoom, Cmd+wheel zoom, vertical wheel scroll, and Shift+vertical wheel horizontal scroll', () => {
    const startVp = { x: 40, y: 30, zoom: 1 };

    // Side-wheel (deltaX !== 0, deltaY === 0, no shift/meta) -> zooms content around pointer
    const afterSideWheel = computeMindMapWheelViewport(startVp, {
      deltaX: -120,
      deltaY: 0,
      shiftKey: false,
      metaKey: false,
      ctrlKey: false,
      pointerX: 200,
      pointerY: 150,
    });
    expect(afterSideWheel.zoom).toBeGreaterThan(1);

    // Vertical wheel -> vertical scroll only
    const afterVerticalWheel = computeMindMapWheelViewport(startVp, {
      deltaX: 0,
      deltaY: 100,
      shiftKey: false,
      metaKey: false,
      ctrlKey: false,
      pointerX: 200,
      pointerY: 150,
    });
    expect(afterVerticalWheel.zoom).toBe(1);
    expect(afterVerticalWheel.y).toBeLessThan(startVp.y);
    expect(afterVerticalWheel.x).toBe(startVp.x);

    // Shift + vertical wheel -> horizontal scroll only
    const afterShiftWheel = computeMindMapWheelViewport(startVp, {
      deltaX: 0,
      deltaY: 100,
      shiftKey: true,
      metaKey: false,
      ctrlKey: false,
      pointerX: 200,
      pointerY: 150,
    });
    expect(afterShiftWheel.zoom).toBe(1);
    expect(afterShiftWheel.x).toBeLessThan(startVp.x);
    expect(afterShiftWheel.y).toBe(startVp.y);
  });

  it('resolves transparent default surface vs persistent custom Style', () => {
    const defaultLight = resolveMindMapSurfaceStyle(
      { backgroundColor: 'transparent', borderColor: 'transparent' },
      'light'
    );
    expect(defaultLight.isTransparent).toBe(true);
    expect(defaultLight.hasCustomBg).toBe(false);
    expect(defaultLight.hasCustomBorder).toBe(false);

    const custom = resolveMindMapSurfaceStyle(
      { backgroundColor: '#1e293b', borderColor: '#06b6d4' },
      'light'
    );
    expect(custom.isTransparent).toBe(false);
    expect(custom.hasCustomBg).toBe(true);
    expect(custom.hasCustomBorder).toBe(true);
    expect(custom.backgroundColor).toBe('#1e293b');
    expect(custom.borderColor).toBe('#06b6d4');
  });

  it('toggles Reading/Editing mode and enters Focus Editing on double-Enter only when MindMap outer frame is selected, exiting on double-Esc', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 100, y: 100 }, false));
    const mainId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;

    // Toggle Reading / Editing
    expect(useProjectStore.getState().nodes[mmId].data.mindmap!.mode).toBe('editing');
    store.setMindMapMode([mmId], 'reading');
    expect(useProjectStore.getState().nodes[mmId].data.mindmap!.mode).toBe('reading');
    store.setMindMapMode([mmId], 'editing');
    expect(useProjectStore.getState().nodes[mmId].data.mindmap!.mode).toBe('editing');

    // Outer frame selected without inner node selection -> single Enter does NOT open Focus Mode or spawn a Page node
    store.setSelectedNodes([mmId]);
    store.setActiveMindMapSelection(null);
    const pageNodeCountBefore = Object.keys(useProjectStore.getState().nodes).length;

    const firstEnter = handleGlobalKeyDown({ key: 'Enter', preventDefault: () => {} });
    expect(firstEnter).toBe(true);
    expect(useProjectStore.getState().focusedMindMapId).toBeNull();
    expect(Object.keys(useProjectStore.getState().nodes).length).toBe(pageNodeCountBefore);

    // Second Enter -> enters Focus Editing
    const secondEnter = handleGlobalKeyDown({ key: 'Enter', preventDefault: () => {} });
    expect(secondEnter).toBe(true);
    expect(useProjectStore.getState().focusedMindMapId).toBe(mmId);

    // If an inner node is selected instead, Enter on Page delegates to inner node (does NOT enter Focus Mode)
    store.setFocusedMindMapId(null);
    store.setSelectedNodes([mmId]);
    store.setActiveMindMapSelection({
      mindmapPath: [mmId],
      nodeIds: [mainId],
      edgeIds: [],
      summaryIds: [],
      boundaryIds: [],
      editingItemId: null,
    });
    handleGlobalKeyDown({ key: 'Enter', preventDefault: () => {} });
    handleGlobalKeyDown({ key: 'Enter', preventDefault: () => {} });
    expect(useProjectStore.getState().focusedMindMapId).toBeNull();

    // Inside Focus Mode, single Esc arms exit without closing; double Esc exits Focus Mode
    store.setFocusedMindMapId(mmId);
    const esc1 = handleFocusMindMapKeyDown({ key: 'Escape', now: 1000, lastEscTime: null, hasTransientState: false });
    expect(esc1.shouldClose).toBe(false);
    expect(esc1.nextLastEscTime).toBe(1000);

    const esc2 = handleFocusMindMapKeyDown({ key: 'Escape', now: 1250, lastEscTime: esc1.nextLastEscTime, hasTransientState: false });
    expect(esc2.shouldClose).toBe(true);
  });

  it('respects SelectionFilter diagram toggle for both Diagram and MindMap nodes on Page canvas', () => {
    const store = useProjectStore.getState();
    expect(isNodeTypeSelectable('diagram', store.selectionFilter)).toBe(true);
    expect(isNodeTypeSelectable('mindmap', store.selectionFilter)).toBe(true);
    expect(isNodeTypeSelectable('shape', store.selectionFilter)).toBe(true);

    store.toggleSelectionFilterItem('diagram');
    const updatedFilter = useProjectStore.getState().selectionFilter;
    expect(updatedFilter.diagram).toBe(false);
    expect(isNodeTypeSelectable('diagram', updatedFilter)).toBe(false);
    expect(isNodeTypeSelectable('mindmap', updatedFilter)).toBe(false);
    expect(isNodeTypeSelectable('shape', updatedFilter)).toBe(true);
  });

  it('discriminates MindMap right-click drag (>5px) vs context menu across macOS, Windows/Linux, and synthetic contextmenu events', () => {
    // 1. macOS right-drag on blank viewport: mousedown -> contextmenu -> mousemove(>5px) -> mouseup => NO menu
    const macBlankDrag = createMindMapRightClickState();
    handleMindMapRightMouseDown(macBlankDrag, 200, 200);
    expect(handleMindMapContextMenuEvent(macBlankDrag, 200, 200, null, 'editing', 1000)).toEqual({
      type: 'none',
    });
    expect(handleMindMapRightMouseMove(macBlankDrag, 220, 205)).toBe(true);
    expect(handleMindMapRightMouseUp(macBlankDrag, 220, 205, 'editing', 1040)).toEqual({
      type: 'none',
    });

    // 2. macOS right-drag starting on an inner node: mousedown -> contextmenu -> mousemove(>5px) -> mouseup => NO node menu
    const macNodeDrag = createMindMapRightClickState();
    handleMindMapRightMouseDown(macNodeDrag, 300, 300);
    expect(handleMindMapContextMenuEvent(macNodeDrag, 300, 300, 'n1', 'editing', 2000)).toEqual({
      type: 'none',
    });
    expect(handleMindMapRightMouseMove(macNodeDrag, 315, 312)).toBe(true);
    expect(handleMindMapRightMouseUp(macNodeDrag, 315, 312, 'editing', 2050)).toEqual({
      type: 'none',
    });

    // 3. macOS stationary right-click (<=5px): opens viewport menu on blank space, node menu on inner node (editing), viewport menu in reading mode
    const macBlankClick = createMindMapRightClickState();
    handleMindMapRightMouseDown(macBlankClick, 250, 250);
    expect(handleMindMapContextMenuEvent(macBlankClick, 250, 250, null, 'editing', 3000)).toEqual({
      type: 'none',
    });
    expect(handleMindMapRightMouseUp(macBlankClick, 252, 251, 'editing', 3030)).toEqual({
      type: 'open-viewport',
      clientX: 250,
      clientY: 250,
    });

    const macNodeClick = createMindMapRightClickState();
    handleMindMapRightMouseDown(macNodeClick, 320, 320);
    expect(handleMindMapContextMenuEvent(macNodeClick, 320, 320, 'n1', 'editing', 4000)).toEqual({
      type: 'none',
    });
    expect(handleMindMapRightMouseUp(macNodeClick, 321, 321, 'editing', 4020)).toEqual({
      type: 'open-node',
      nodeId: 'n1',
      clientX: 320,
      clientY: 320,
    });

    const macReadingNodeClick = createMindMapRightClickState();
    handleMindMapRightMouseDown(macReadingNodeClick, 320, 320);
    expect(handleMindMapContextMenuEvent(macReadingNodeClick, 320, 320, 'n1', 'reading', 5000)).toEqual({
      type: 'none',
    });
    expect(handleMindMapRightMouseUp(macReadingNodeClick, 320, 320, 'reading', 5020)).toEqual({
      type: 'open-viewport',
      clientX: 320,
      clientY: 320,
    });

    // 4. Windows/Linux sequence: mousedown -> mousemove(>5px) -> mouseup -> trailing contextmenu suppressed; <=5px opens on contextmenu
    const winDrag = createMindMapRightClickState();
    handleMindMapRightMouseDown(winDrag, 100, 100);
    expect(handleMindMapRightMouseMove(winDrag, 118, 100)).toBe(true);
    expect(handleMindMapRightMouseUp(winDrag, 118, 100, 'editing', 6000)).toEqual({
      type: 'none',
    });
    expect(handleMindMapContextMenuEvent(winDrag, 118, 100, null, 'editing', 6010)).toEqual({
      type: 'none',
    });

    const winClick = createMindMapRightClickState();
    handleMindMapRightMouseDown(winClick, 100, 100);
    expect(handleMindMapRightMouseUp(winClick, 101, 102, 'editing', 7000)).toEqual({
      type: 'none',
    });
    expect(handleMindMapContextMenuEvent(winClick, 101, 102, 'n2', 'editing', 7010)).toEqual({
      type: 'open-node',
      nodeId: 'n2',
      clientX: 101,
      clientY: 102,
    });

    // 5. Standalone synthetic contextmenu event (e.g. dispatchEvent without prior mousedown)
    const synthetic = createMindMapRightClickState();
    expect(handleMindMapContextMenuEvent(synthetic, 400, 300, null, 'editing', 8000)).toEqual({
      type: 'open-viewport',
      clientX: 400,
      clientY: 300,
    });
    expect(handleMindMapContextMenuEvent(synthetic, 420, 310, 'n3', 'editing', 8500)).toEqual({
      type: 'open-node',
      nodeId: 'n3',
      clientX: 420,
      clientY: 310,
    });
  });

  it('builds MindMap Viewport context menu items strictly per mode (Editing tools-only vs Reading compact)', () => {
    const editingItems = getMindMapViewportContextMenuItems('editing', true, false);
    expect(editingItems).toEqual([
      'select',
      'text',
      'shape',
      'connect',
      'image',
      'diagram',
      'mindmap',
    ]);
    expect(editingItems).not.toContain('fit');

    expect(getMindMapViewportContextMenuItems('reading', true, false)).toEqual([
      'fit',
      'back-to-main',
      'switch-editing',
      'enter-focus',
    ]);
    expect(getMindMapViewportContextMenuItems('reading', false, false)).toEqual([
      'fit',
      'switch-editing',
      'enter-focus',
    ]);
    expect(getMindMapViewportContextMenuItems('reading', true, true)).toEqual([
      'fit',
      'back-to-main',
      'switch-editing',
    ]);
  });

  it('resolves left-drag background action as marquee in Editing Mode (select/connect) and pan in Reading Mode', () => {
    expect(resolveMindMapBackgroundLeftMouseAction('reading', 'select')).toBe('pan');
    expect(resolveMindMapBackgroundLeftMouseAction('reading', 'text')).toBe('pan');
    expect(resolveMindMapBackgroundLeftMouseAction('editing', 'select')).toBe('marquee');
    expect(resolveMindMapBackgroundLeftMouseAction('editing', 'connect')).toBe('marquee');
    expect(resolveMindMapBackgroundLeftMouseAction('editing', 'text')).toBe('spawn-tool');
    expect(resolveMindMapBackgroundLeftMouseAction('editing', 'shape')).toBe('spawn-tool');
    expect(resolveMindMapBackgroundLeftMouseAction('editing', 'image' as any)).toBe('spawn-tool');
    expect(resolveMindMapBackgroundLeftMouseAction('editing', 'diagram')).toBe('spawn-tool');
    expect(resolveMindMapBackgroundLeftMouseAction('editing', 'mindmap')).toBe('spawn-tool');
  });

  it('computes MindMap marquee selection using partial intersection (excludes hidden/branches/boundaries, includes dual-hit connectors & Shift additive)', () => {
    let doc = createDefaultMindMapDocument({ isDark: false, initialLabel: 'Main' });
    const rootId = doc.mainRootId!;

    const c1 = addMindMapChildNode(doc, rootId, 'Research');
    doc = c1.doc;
    const c2 = addMindMapChildNode(doc, rootId, 'Design');
    doc = c2.doc;
    const c1a = addMindMapChildNode(doc, c1.nodeId!, 'Interview');
    doc = c1a.doc;

    // Add a standalone floating node with free Connector from c2
    const floatRes = addNodeToMindMapDocument(doc, {
      type: 'shape',
      position: { x: 600, y: 20 },
      width: 140,
      height: 50,
      label: 'Floating',
      isFloating: true,
      isMindMapRoot: true,
    });
    doc = floatRes.doc;
    const connRes = addConnectorToMindMapDocument(doc, {
      source: c2.nodeId!,
      target: floatRes.nodeId,
    });
    doc = connRes!.doc;
    const conn2Res = addConnectorToMindMapDocument(doc, {
      source: rootId,
      target: c2.nodeId!,
    });
    doc = conn2Res!.doc;

    // Wrap c1 & c2 in a Boundary (boundary should never pollute node/edge marquee selection)
    doc = addBoundaryToMindMapDocument(doc, [c1.nodeId!, c2.nodeId!], 'Group').doc;

    // Collapse c1 so c1a becomes hidden
    doc = toggleNodeCollapseInMindMapDocument(doc, c1.nodeId!);

    const n1 = doc.nodes.find((n) => n.id === c1.nodeId!)!;
    const n2 = doc.nodes.find((n) => n.id === c2.nodeId!)!;

    // Drag BR -> TL touching only a small slice of n1 and n2 (partial intersection!)
    const startPt = { x: Math.max(n1.position.x, n2.position.x) + 25, y: n2.position.y + 20 };
    const endPt = { x: Math.min(n1.position.x, n2.position.x) + 5, y: n1.position.y + 10 };
    const res = computeMindMapMarqueeSelection(doc, startPt, endPt);

    expect(res.nodeIds).toContain(c1.nodeId!);
    expect(res.nodeIds).toContain(c2.nodeId!);
    expect(res.nodeIds).not.toContain(rootId);
    expect(res.nodeIds).not.toContain(c1a.nodeId!); // hidden collapsed descendant excluded
    expect(res.edgeIds).toEqual([]); // neither connector has both endpoints in selection

    // Shift-additive preserves existing Floating + its endpoint, selecting the connector between c2 & Floating
    const additiveRes = computeMindMapMarqueeSelection(doc, startPt, endPt, {
      additiveNodeIds: [floatRes.nodeId],
    });
    expect(additiveRes.nodeIds).toContain(c1.nodeId!);
    expect(additiveRes.nodeIds).toContain(c2.nodeId!);
    expect(additiveRes.nodeIds).toContain(floatRes.nodeId);
    expect(additiveRes.edgeIds).toEqual([connRes!.edgeId]); // branch edges & half-covered conn2 excluded
  });
});
