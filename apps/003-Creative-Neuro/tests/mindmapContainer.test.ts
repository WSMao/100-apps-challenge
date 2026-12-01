import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import {
  createStandaloneMindMapPayload,
  computeMindMapViewportForFit,
  computeMindMapWheelViewport,
} from '../src/engine/index.ts';
import { resolveMindMapSurfaceStyle } from '../src/components/mindmap/MindMapNode.tsx';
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
});
