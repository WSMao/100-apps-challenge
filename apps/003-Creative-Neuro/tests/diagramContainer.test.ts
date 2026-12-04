import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import {
  createDefaultDiagramDocument,
  createStandaloneDiagramPayload,
  computeDiagramViewportForFit,
  computeDiagramWheelViewport,
} from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import ShapeNode, { quickAddDirectionalNode } from '../src/components/canvas/nodes/ShapeNode.tsx';
import {
  DiagramNode,
  resolveDiagramContainerSurfaceStyle,
} from '../src/components/canvas/nodes/DiagramNode.tsx';

describe('Ticket #82: DiagramDocument Container, Adaptive Surface, + Handles & Independent Viewport', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });
  it('createDefaultDiagramDocument & createStandaloneDiagramPayload initialize with Ticket #82 defaults', () => {
    const doc = createDefaultDiagramDocument();
    expect(doc.mode).toBe('editing');
    expect(doc.mermaidPanelOpen).toBe(false);
    expect(doc.pureMermaidMode).toBe(false);
    expect(doc.mermaidType).toBe('flowchart');
    expect(doc.continuousLayout).toBe(false);
    expect(doc.diagramOrientation).toBe('TB');
    expect(doc.lineJumpsEnabled).toBe(false);
    expect(doc.connectorRouting).toBe('smoothstep');
    expect(doc.layoutSpacing).toBe('normal');
    expect(doc.viewport).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(doc.nodes).toEqual([]);
    expect(doc.edges).toEqual([]);

    const payload = createStandaloneDiagramPayload({ x: 180, y: 140 }, false);
    expect(payload.type).toBe('diagram');
    expect(payload.position).toEqual({ x: 180, y: 140 });
    expect(payload.data.backgroundColor).toBe('transparent');
    expect(payload.data.borderColor).toBe('transparent');
    expect(payload.data.diagramMode).toBe('embedded');
    expect(payload.data.diagramOrientation).toBe('TB');
    expect(payload.data.continuousLayout).toBe(false);
    expect(payload.data.diagram).toBeDefined();
    expect(payload.data.diagram?.mode).toBe('editing');
    expect(payload.data.diagram?.mermaidPanelOpen).toBe(false);
    expect(payload.data.diagram?.pureMermaidMode).toBe(false);
    expect(payload.data.diagram?.mermaidType).toBe('flowchart');
  });

  it('computeDiagramViewportForFit fits inner nodes inside frame and computeDiagramWheelViewport handles zoom/scroll', () => {
    expect(computeDiagramViewportForFit([], 400, 300, 24)).toEqual({ x: 0, y: 0, zoom: 1 });

    const nodes = [
      { id: 'n1', type: 'shape' as const, position: { x: 0, y: 0 }, width: 160, height: 60, data: { label: 'A' } },
      { id: 'n2', type: 'shape' as const, position: { x: 900, y: 600 }, width: 160, height: 60, data: { label: 'B' } },
    ];
    const fitVp = computeDiagramViewportForFit(nodes, 400, 300, 24);
    expect(fitVp.zoom).toBeLessThan(1);
    expect(fitVp.zoom).toBeGreaterThan(0.1);
    expect(0 * fitVp.zoom + fitVp.x).toBeGreaterThanOrEqual(0);
    expect(1060 * fitVp.zoom + fitVp.x).toBeLessThanOrEqual(400.5);
    expect(660 * fitVp.zoom + fitVp.y).toBeLessThanOrEqual(300.5);

    const startVp = { x: 40, y: 30, zoom: 1 };
    const afterSideWheel = computeDiagramWheelViewport(startVp, {
      deltaX: -120,
      deltaY: 0,
      shiftKey: false,
      metaKey: false,
      ctrlKey: false,
      pointerX: 200,
      pointerY: 150,
    });
    expect(afterSideWheel.zoom).toBeGreaterThan(1);

    const afterVertical = computeDiagramWheelViewport(startVp, {
      deltaX: 0,
      deltaY: 100,
      shiftKey: false,
      metaKey: false,
      ctrlKey: false,
      pointerX: 200,
      pointerY: 150,
    });
    expect(afterVertical.y).toBeLessThan(startVp.y);
    expect(afterVertical.zoom).toBe(1);

    const afterShiftVertical = computeDiagramWheelViewport(startVp, {
      deltaX: 0,
      deltaY: 100,
      shiftKey: true,
      metaKey: false,
      ctrlKey: false,
      pointerX: 200,
      pointerY: 150,
    });
    expect(afterShiftVertical.x).toBeLessThan(startVp.x);
    expect(afterShiftVertical.y).toBe(startVp.y);
  });

  it('addNode & spawnNodeForLastCreatedType initialize isolated DiagramDocument with transparent surface and defaults', () => {
    const store = useProjectStore.getState();
    const diagId = store.addNode(createStandaloneDiagramPayload({ x: 120, y: 160 }, false));

    const created = useProjectStore.getState().nodes[diagId];
    expect(created.type).toBe('diagram');
    expect(created.data.backgroundColor).toBe('transparent');
    expect(created.data.borderColor).toBe('transparent');
    expect(created.data.diagram?.mode).toBe('editing');
    expect(created.data.diagram?.mermaidPanelOpen).toBe(false);
    expect(created.data.diagram?.pureMermaidMode).toBe(false);
    expect(created.data.diagram?.mermaidType).toBe('flowchart');
    expect(created.data.diagram?.continuousLayout).toBe(false);
    expect(created.data.diagram?.diagramOrientation).toBe('TB');

    expect(useProjectStore.getState().lastCreatedNodeType).toBe('diagram');
    const spawnedId = useProjectStore.getState().spawnNodeForLastCreatedType({ x: 700, y: 400 });
    const spawned = useProjectStore.getState().nodes[spawnedId];
    expect(spawned.type).toBe('diagram');
    expect(spawned.data.diagram?.mode).toBe('editing');
    expect(spawned.data.diagram?.mermaidPanelOpen).toBe(false);
    expect(spawned.data.diagram?.mermaidType).toBe('flowchart');
    expect(spawned.data.diagram?.diagramOrientation).toBe('TB');
  });

  it('setDiagramViewport & fitDiagramViewport update viewport without polluting undo history, and outer resize/drag/Page Auto Layout do not mutate DiagramDocument', () => {
    const store = useProjectStore.getState();
    const innerNodes = [
      { id: 'dn1', type: 'shape' as const, position: { x: 20, y: 30 }, width: 160, height: 60, data: { label: 'Step 1' } },
      { id: 'dn2', type: 'shape' as const, position: { x: 820, y: 530 }, width: 160, height: 60, data: { label: 'Step 2' } },
    ];
    const diagId = store.addNode(
      createStandaloneDiagramPayload({ x: 100, y: 100 }, false, { nodes: innerNodes })
    );
    const otherShapeId = store.addNode({
      type: 'shape',
      position: { x: 100, y: 100 },
      width: 160,
      height: 60,
      data: { label: 'Other' },
    });
    store.addEdge({ source: diagId, target: otherShapeId, sourceHandle: 'right', targetHandle: 'left' });

    useProjectStore.temporal.getState().clear();
    const pastBefore = useProjectStore.temporal.getState().pastStates.length;

    // 1. Viewport pan/zoom & fit do not pollute Zundo undo stack
    (useProjectStore.getState() as any).setDiagramViewport(diagId, { x: -45, y: 20, zoom: 1.25 });
    expect(useProjectStore.getState().nodes[diagId].data.diagram?.viewport).toEqual({
      x: -45,
      y: 20,
      zoom: 1.25,
    });
    expect(useProjectStore.temporal.getState().pastStates.length).toBe(pastBefore);

    (useProjectStore.getState() as any).fitDiagramViewport(diagId, 520, 306);
    const fittedVp = useProjectStore.getState().nodes[diagId].data.diagram?.viewport;
    expect(fittedVp?.zoom).toBeLessThan(1);
    expect(useProjectStore.temporal.getState().pastStates.length).toBe(pastBefore);

    // 2. Outer resize & outer drag do NOT mutate inner viewport zoom or inner node positions
    const zoomBeforeResize = fittedVp!.zoom;
    useProjectStore.getState().onNodesChange([
      { id: diagId, type: 'dimensions', resizing: true, dimensions: { width: 840, height: 560 } },
      { id: diagId, type: 'position', position: { x: 350, y: 260 }, dragging: false },
    ]);
    const afterOuterTransform = useProjectStore.getState().nodes[diagId];
    expect(afterOuterTransform.data.diagram?.viewport.zoom).toBe(zoomBeforeResize);
    expect(afterOuterTransform.data.diagram?.nodes.map((n) => n.position)).toEqual([
      { x: 20, y: 30 },
      { x: 820, y: 530 },
    ]);

    // 3. Page Auto Layout repositions outer nodes but leaves DiagramDocument inner nodes & viewport untouched
    useProjectStore.getState().autoLayoutPage('TB');
    const afterPageLayout = useProjectStore.getState().nodes[diagId];
    expect(afterPageLayout.data.diagram?.nodes.map((n) => n.position)).toEqual([
      { x: 20, y: 30 },
      { x: 820, y: 530 },
    ]);
    expect(afterPageLayout.data.diagram?.viewport.zoom).toBe(zoomBeforeResize);
  });

  it('quickAddDirectionalNode from DiagramNode spawns a standard 160x60 Shape node and connects it', () => {
    const store = useProjectStore.getState();
    const diagId = store.addNode(createStandaloneDiagramPayload({ x: 200, y: 200 }, false));

    const result = quickAddDirectionalNode(diagId, 'right');
    expect(result).not.toBeNull();

    const updated = useProjectStore.getState();
    const spawned = updated.nodes[result!.nodeId];
    expect(spawned).toBeDefined();
    expect(spawned.type).toBe('shape');
    expect(spawned.width).toBe(160);
    expect(spawned.height).toBe(60);
    expect(spawned.data?.backgroundColor).not.toBe('transparent');

    const edge = Object.values(updated.edges).find(
      (e) => e.source === diagId && e.target === result!.nodeId
    );
    expect(edge).toBeDefined();
    expect(edge?.sourceHandle).toBe('right');
    expect(edge?.targetHandle).toBe('left');
  });

  it('resolveDiagramContainerSurfaceStyle defaults to transparent adaptive surface and preserves custom Style', () => {
    const lightDefault = resolveDiagramContainerSurfaceStyle({}, 'light');
    expect(lightDefault.isTransparent).toBe(true);
    expect(lightDefault.backgroundColor).toBe('transparent');
    expect(lightDefault.borderColor).toBe('transparent');

    const darkDefault = resolveDiagramContainerSurfaceStyle({}, 'dark');
    expect(darkDefault.isTransparent).toBe(true);
    expect(darkDefault.backgroundColor).toBe('transparent');

    const custom = resolveDiagramContainerSurfaceStyle(
      { backgroundColor: '#1e293b', borderColor: '#38bdf8' },
      'light'
    );
    expect(custom.isTransparent).toBe(false);
    expect(custom.hasCustomBg).toBe(true);
    expect(custom.hasCustomBorder).toBe(true);
    expect(custom.backgroundColor).toBe('#1e293b');
    expect(custom.borderColor).toBe('#38bdf8');
  });

  it('DiagramNode renders dual-layer 4-edge + ConnectorHandles, Workflow icon, adaptive transparent surface, and independent viewport world', () => {
    const store = useProjectStore.getState();
    const diagId = store.addNode(
      createStandaloneDiagramPayload({ x: 100, y: 100 }, false, {
        nodes: [
          {
            id: 'inner-1',
            type: 'shape',
            position: { x: 40, y: 50 },
            width: 140,
            height: 50,
            data: { label: 'Inner Step' },
          },
        ],
        viewport: { x: 12, y: 18, zoom: 0.85 },
      })
    );
    const diagNode = useProjectStore.getState().nodes[diagId];

    const diagHtml = renderToStaticMarkup(
      React.createElement(
        ReactFlowProvider,
        null,
        React.createElement(DiagramNode, {
          id: diagId,
          type: 'diagram',
          data: diagNode.data,
          selected: false,
          isConnectable: true,
          zIndex: 1,
          positionAbsoluteX: 100,
          positionAbsoluteY: 100,
          dragging: false,
          draggable: true,
          selectable: true,
          deletable: true,
          width: diagNode.width || 520,
          height: diagNode.height || 340,
        } as any)
      )
    );

    const shapeHtml = renderToStaticMarkup(
      React.createElement(
        ReactFlowProvider,
        null,
        React.createElement(ShapeNode, {
          id: 'shape-ref',
          type: 'shape',
          data: { label: 'Ref', locked: false },
          selected: false,
          isConnectable: true,
          zIndex: 1,
          positionAbsoluteX: 0,
          positionAbsoluteY: 0,
          dragging: false,
          draggable: true,
          selectable: true,
          deletable: true,
          width: 160,
          height: 60,
        } as any)
      )
    );

    // Must NOT contain legacy dot handles
    expect(diagHtml).not.toContain('!w-2.5 !h-2.5 !bg-indigo-400');

    // Dual-layer 4-edge + ConnectorHandles matching ShapeNode
    expect(diagHtml).toMatch(/class="[^"]*\bgroup\b[^"]*"/);
    for (const dir of ['top', 'right', 'bottom', 'left'] as const) {
      expect(diagHtml).toContain(`data-handleid="${dir}"`);
      const sourceRegex = new RegExp(
        `class="[^"]*!w-5 !h-5[^"]*opacity-0 group-hover:opacity-100[^"]*"[^>]*data-handleid="${dir}"|data-handleid="${dir}"[^>]*class="[^"]*!w-5 !h-5[^"]*opacity-0 group-hover:opacity-100[^"]*"`
      );
      expect(diagHtml).toMatch(sourceRegex);
    }
    const diagHandleMatches = diagHtml.match(/react-flow__handle/g) || [];
    const shapeHandleMatches = shapeHtml.match(/react-flow__handle/g) || [];
    expect(diagHandleMatches.length).toBe(shapeHandleMatches.length);

    // Adaptive transparent surface, Workflow icon, title, Fit button, and independent viewport world
    expect(diagHtml).toContain('data-diagram-container="true"');
    expect(diagHtml).toContain('data-diagram-viewport="true"');
    expect(diagHtml).toContain('data-diagram-world="true"');
    expect(diagHtml).toContain('data-transparent="true"');
    expect(diagHtml).toContain('data-testid="diagram-title"');
    expect(diagHtml).toContain(`data-testid="diagram-fit-${diagId}"`);
    expect(diagHtml).toContain('lucide-workflow');
    expect(diagHtml).toContain('translate(12px, 18px) scale(0.85)');
    expect(diagHtml).toContain('Inner Step');
  });
});
