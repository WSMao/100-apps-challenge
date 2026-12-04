import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import {
  createStandaloneDiagramPayload,
  resolveActiveEditingDiagramPath,
} from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import { DiagramContainerBox } from '../src/components/diagram/DiagramViewportCanvas.tsx';
import { Toolbar } from '../src/components/workspace/Toolbar.tsx';

describe('Ticket #83: Diagram Page Direct Editing & Isolation', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('Slice 1a: enforces Reading Mode read-only guard while preserving independent viewport pan/fit', () => {
    const store = useProjectStore.getState();
    const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 100, y: 100 }));
    store.setSelectedNodes([diagramId]);

    expect(resolveActiveEditingDiagramPath(useProjectStore.getState())).toEqual([diagramId]);

    // Switch to Reading Mode
    store.setDiagramMode(diagramId, 'reading');
    expect(useProjectStore.getState().nodes[diagramId].data.diagram?.mode).toBe('reading');
    expect(resolveActiveEditingDiagramPath(useProjectStore.getState())).toBeNull();

    // Reading Mode blocks inner mutations
    const blockedNodeId = store.addDiagramInnerNode(diagramId, {
      type: 'shape',
      position: { x: 20, y: 20 },
      data: { label: 'Should Not Exist' },
    });
    expect(blockedNodeId).toBeNull();
    expect(useProjectStore.getState().nodes[diagramId].data.diagram?.nodes).toHaveLength(0);

    // Reading Mode still allows viewport pan/zoom/fit
    store.setDiagramViewport(diagramId, { x: 45, y: -30, zoom: 1.25 });
    expect(useProjectStore.getState().nodes[diagramId].data.diagram?.viewport).toEqual({
      x: 45,
      y: -30,
      zoom: 1.25,
    });
  });

  it('Slice 1b: creates all inner Canvas Object types and Connectors isolated from Page state', () => {
    const store = useProjectStore.getState();
    const initialPageNodeCount = Object.keys(store.nodes).length;
    const initialPageEdgeCount = Object.keys(store.edges).length;

    const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 120, y: 120 }));
    store.setSelectedNodes([diagramId]);

    const shapeId = store.addDiagramInnerNode(diagramId, {
      type: 'shape',
      position: { x: 20, y: 20 },
      data: { label: 'Inner Shape', shapeType: 'rounded' },
    });
    const lineId = store.addDiagramInnerNode(diagramId, {
      type: 'line',
      position: { x: 20, y: 110 },
      data: { label: '' },
    });
    const textId = store.addDiagramInnerNode(diagramId, {
      type: 'text',
      position: { x: 200, y: 20 },
      data: { label: 'Inner Note' },
    });
    const imageId = store.addDiagramInnerNode(diagramId, {
      type: 'image',
      position: { x: 200, y: 100 },
      data: { label: 'Inner Image' },
    });
    const freehandId = store.addDiagramInnerNode(diagramId, {
      type: 'freehand',
      position: { x: 20, y: 180 },
      data: { label: '', freehandPoints: [{ x: 0, y: 0 }, { x: 40, y: 20 }] },
    });
    const frameId = store.addDiagramInnerNode(diagramId, {
      type: 'frame',
      position: { x: 320, y: 20 },
      width: 240,
      height: 180,
      data: { label: 'Inner Frame', title: 'Inner Frame' },
    });
    const nestedDiagramId = store.addDiagramInnerNode(diagramId, {
      type: 'diagram',
      position: { x: 320, y: 220 },
      data: { label: 'Nested Diagram', title: 'Nested Diagram' },
    });
    const nestedMindMapId = store.addDiagramInnerNode(diagramId, {
      type: 'mindmap',
      position: { x: 20, y: 260 },
      data: { label: 'Nested MindMap', title: 'Nested MindMap' },
    });

    expect(shapeId).toBeTruthy();
    expect(lineId).toBeTruthy();
    expect(textId).toBeTruthy();
    expect(imageId).toBeTruthy();
    expect(freehandId).toBeTruthy();
    expect(frameId).toBeTruthy();
    expect(nestedDiagramId).toBeTruthy();
    expect(nestedMindMapId).toBeTruthy();

    const edgeId = store.addDiagramInnerEdge(diagramId, {
      source: shapeId!,
      target: textId!,
      type: 'smoothstep',
      data: { routingType: 'smoothstep' },
    });
    expect(edgeId).toBeTruthy();

    const afterState = useProjectStore.getState();
    const doc = afterState.nodes[diagramId].data.diagram!;
    expect(doc.nodes).toHaveLength(8);
    expect(doc.edges).toHaveLength(1);
    expect(doc.nodes.find((n) => n.id === nestedDiagramId)?.data.diagram).toBeDefined();
    expect(doc.nodes.find((n) => n.id === nestedMindMapId)?.data.mindmap).toBeDefined();

    // Page nodes/edges only gained the 1 outer Diagram container
    expect(Object.keys(afterState.nodes).length).toBe(initialPageNodeCount + 1);
    expect(Object.keys(afterState.edges).length).toBe(initialPageEdgeCount);

    // Selecting inner node clears outer selection; exiting clears activeDiagramSelection
    expect(afterState.selectedNodeIds).toEqual([]);
    expect(afterState.activeDiagramSelection?.diagramPath).toEqual([diagramId]);

    store.setSelectedNodes([]);
    expect(useProjectStore.getState().activeDiagramSelection).toBeNull();
    expect(resolveActiveEditingDiagramPath(useProjectStore.getState())).toBeNull();
  });

  it('Slice 2a: supports Lock and Alignment on inner Diagram nodes without affecting Page nodes', () => {
    const store = useProjectStore.getState();
    const pageShapeId = store.addNode({
      type: 'shape',
      position: { x: 500, y: 500 },
      width: 160,
      height: 60,
      data: { label: 'Page Node' },
    });
    const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 80, y: 80 }));
    const n1 = store.addDiagramInnerNode(diagramId, {
      type: 'shape',
      position: { x: 20, y: 40 },
      width: 160,
      height: 60,
      data: { label: 'N1' },
    })!;
    const n2 = store.addDiagramInnerNode(diagramId, {
      type: 'shape',
      position: { x: 220, y: 120 },
      width: 160,
      height: 60,
      data: { label: 'N2' },
    })!;

    // Lock N1
    store.toggleDiagramInnerLock(diagramId, [n1]);
    expect(
      useProjectStore
        .getState()
        .nodes[diagramId].data.diagram?.nodes.find((n) => n.id === n1)?.locked
    ).toBe(true);

    // Align left: N1 is locked so it stays at x=20, N2 moves to x=20
    store.alignDiagramInnerNodes(diagramId, [n1, n2], 'align-left');
    const docAfterAlign = useProjectStore.getState().nodes[diagramId].data.diagram!;
    expect(docAfterAlign.nodes.find((n) => n.id === n1)?.position).toEqual({ x: 20, y: 40 });
    expect(docAfterAlign.nodes.find((n) => n.id === n2)?.position.x).toBe(20);

    // Page node was never touched
    expect(useProjectStore.getState().nodes[pageShapeId].position).toEqual({ x: 500, y: 500 });
  });

  it('Slice 2b: routes Cmd+G Logical Group, Cmd+Arrow nudge, Delete, and Escape to active DiagramDocument', () => {
    const store = useProjectStore.getState();
    const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 80, y: 80 }));
    const n1 = store.addDiagramInnerNode(diagramId, {
      type: 'shape',
      position: { x: 20, y: 20 },
      data: { label: 'A' },
    })!;
    const n2 = store.addDiagramInnerNode(diagramId, {
      type: 'shape',
      position: { x: 220, y: 20 },
      data: { label: 'B' },
    })!;

    store.setActiveDiagramSelection({
      diagramPath: [diagramId],
      nodeIds: [n1, n2],
      edgeIds: [],
      editingItemId: null,
    });

    // Cmd+G groups inner nodes
    expect(handleGlobalKeyDown({ key: 'g', metaKey: true })).toBe(true);
    const groupedDoc = useProjectStore.getState().nodes[diagramId].data.diagram!;
    const g1 = groupedDoc.nodes.find((n) => n.id === n1)?.groupId;
    const g2 = groupedDoc.nodes.find((n) => n.id === n2)?.groupId;
    expect(g1).toBeTruthy();
    expect(g1).toBe(g2);

    // Cmd+ArrowRight nudges inner nodes by 1px
    expect(handleGlobalKeyDown({ key: 'ArrowRight', metaKey: true })).toBe(true);
    const nudgedDoc = useProjectStore.getState().nodes[diagramId].data.diagram!;
    expect(nudgedDoc.nodes.find((n) => n.id === n1)?.position.x).toBe(21);
    expect(nudgedDoc.nodes.find((n) => n.id === n2)?.position.x).toBe(221);

    // Cmd+G again ungroups
    expect(handleGlobalKeyDown({ key: 'g', metaKey: true })).toBe(true);
    const ungroupedDoc = useProjectStore.getState().nodes[diagramId].data.diagram!;
    expect(ungroupedDoc.nodes.find((n) => n.id === n1)?.groupId).toBeUndefined();

    // Delete removes only selected inner node(s)
    store.setActiveDiagramSelection({
      diagramPath: [diagramId],
      nodeIds: [n2],
      edgeIds: [],
      editingItemId: null,
    });
    expect(handleGlobalKeyDown({ key: 'Delete' })).toBe(true);
    expect(useProjectStore.getState().nodes[diagramId].data.diagram?.nodes).toHaveLength(1);
    // Outer diagram still exists on Page
    expect(useProjectStore.getState().nodes[diagramId]).toBeDefined();

    // Escape exits activeDiagramSelection
    expect(handleGlobalKeyDown({ key: 'Escape' })).toBe(true);
    expect(useProjectStore.getState().activeDiagramSelection).toBeNull();
  });

  it('Slice 3a: DiagramContainerBox renders Reading/Editing mode toggle and inner Floating Action Bar when inner items are selected', () => {
    const store = useProjectStore.getState();
    const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 80, y: 80 }));
    const n1 = store.addDiagramInnerNode(diagramId, {
      type: 'shape',
      position: { x: 20, y: 20 },
      data: { label: 'Inner Box' },
    })!;

    const node = useProjectStore.getState().nodes[diagramId];
    const editingHtml = renderToStaticMarkup(
      React.createElement(
        ReactFlowProvider,
        null,
        React.createElement(DiagramContainerBox, {
          node,
          isOuterSelected: false,
          isDark: false,
          onResizeMouseDown: () => {},
          showPageActionBar: true,
        })
      )
    );

    expect(editingHtml).toContain(`data-testid="diagram-mode-toggle-${diagramId}"`);
    expect(editingHtml).toContain('Edit');
    expect(editingHtml).toContain(`data-testid="diagram-inner-floating-bar-${diagramId}"`);

    // Switch to Reading mode: inner floating bar disappears and toggle shows Reading
    store.setDiagramMode(diagramId, 'reading');
    const readingNode = useProjectStore.getState().nodes[diagramId];
    const readingHtml = renderToStaticMarkup(
      React.createElement(
        ReactFlowProvider,
        null,
        React.createElement(DiagramContainerBox, {
          node: readingNode,
          isOuterSelected: true,
          isDark: false,
          onResizeMouseDown: () => {},
          showPageActionBar: true,
        })
      )
    );

    expect(readingHtml).toContain('Reading');
    expect(readingHtml).not.toContain(`data-testid="diagram-inner-floating-bar-${diagramId}"`);
  });

  it('Slice 3b: Toolbar reflects active editing Diagram target and reverts to Page when exited or in Reading mode', () => {
    const store = useProjectStore.getState();
    const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 80, y: 80 }));
    store.setSelectedNodes([diagramId]);

    const activeToolbarHtml = renderToStaticMarkup(React.createElement(Toolbar));
    expect(activeToolbarHtml.slice(0, 450)).toContain(`data-active-diagram-target="${diagramId}"`);

    // Reading mode reverts Toolbar target to Page
    store.setDiagramMode(diagramId, 'reading');
    const readingToolbarHtml = renderToStaticMarkup(React.createElement(Toolbar));
    expect(readingToolbarHtml).toContain('data-active-diagram-target=""');

    // Back to Editing mode and inner selection active -> targets diagramId
    store.setDiagramMode(diagramId, 'editing');
    store.setActiveDiagramSelection({
      diagramPath: [diagramId],
      nodeIds: [],
      edgeIds: [],
      editingItemId: null,
    });
    const innerActiveToolbarHtml = renderToStaticMarkup(React.createElement(Toolbar));
    expect(innerActiveToolbarHtml).toContain(`data-active-diagram-target="${diagramId}"`);

    // Clicking outside (clearing selection) reverts Toolbar target to Page
    store.setSelectedNodes([]);
    const pageToolbarHtml = renderToStaticMarkup(React.createElement(Toolbar));
    expect(pageToolbarHtml).toContain('data-active-diagram-target=""');
  });
});
