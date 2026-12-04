import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import { createStandaloneDiagramPayload } from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { DiagramContainerBox } from '../src/components/diagram/DiagramViewportCanvas.tsx';
import {
  DiagramAutoLayoutControls,
  AUTO_LAYOUT_FLASH_MS,
} from '../src/components/diagram/DiagramAutoLayoutControls.tsx';
import FocusDiagramModal from '../src/components/editor/FocusDiagramModal.tsx';

describe('Ticket #84: Diagram Focus Mode, Auto Layout 1s Feedback & Pop-out Menu', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('Auto Layout does not place unlocked nodes overlapping a locked node', () => {
    const store = useProjectStore.getState();
    const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    // Locked node sits where ELK would place the first layer (origin 100,100)
    store.addDiagramInnerNode(diagramId, {
      id: 'lk', type: 'shape', position: { x: 100, y: 240 }, locked: true,
      data: { label: 'L', locked: true },
    });
    const a = store.addDiagramInnerNode(diagramId, { id: 'ua', type: 'shape', position: { x: 0, y: 0 }, data: { label: 'A' } })!;
    const b = store.addDiagramInnerNode(diagramId, { id: 'ub', type: 'shape', position: { x: 0, y: 0 }, data: { label: 'B' } })!;
    store.addDiagramInnerEdge(diagramId, { source: a, target: b, type: 'smoothstep' });
    useProjectStore.getState().runDiagramAutoLayout(diagramId);

    const doc = useProjectStore.getState().nodes[diagramId].data.diagram!;
    const lk = doc.nodes.find((n) => n.id === 'lk')!;
    expect(lk.position).toEqual({ x: 100, y: 240 });
    const box = (n: typeof lk) => ({ x: n.position.x, y: n.position.y, w: n.width ?? 160, h: n.height ?? 60 });
    const L = box(lk);
    for (const id of [a, b]) {
      const r = box(doc.nodes.find((n) => n.id === id)!);
      const overlap = r.x < L.x + L.w && r.x + r.w > L.x && r.y < L.y + L.h && r.y + r.h > L.y;
      expect(overlap).toBe(false);
    }
  });

  it('Slice 1: runDiagramAutoLayout runs ELK layout, skips Lock=true nodes, and continuousLayout auto-layouts on structural changes', () => {
    const store = useProjectStore.getState();
    const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 100, y: 100 }));

    const lockedId = store.addDiagramInnerNode(diagramId, {
      id: 'locked-n',
      type: 'shape',
      position: { x: 500, y: 500 },
      locked: true,
      data: { label: 'Locked', locked: true },
    })!;
    const n1 = store.addDiagramInnerNode(diagramId, {
      id: 'n1',
      type: 'shape',
      position: { x: 10, y: 10 },
      data: { label: 'Start' },
    })!;
    const n2 = store.addDiagramInnerNode(diagramId, {
      id: 'n2',
      type: 'shape',
      position: { x: 10, y: 10 },
      data: { label: 'End' },
    })!;
    store.addDiagramInnerEdge(diagramId, {
      source: n1,
      target: n2,
      type: 'smoothstep',
    });

    // Run one-shot ELK Auto Layout
    (useProjectStore.getState() as unknown as Record<string, (...args: unknown[]) => void>).runDiagramAutoLayout(diagramId);

    const afterLayout = useProjectStore.getState().nodes[diagramId].data.diagram!;
    const laidLocked = afterLayout.nodes.find((n) => n.id === lockedId)!;
    const laidN1 = afterLayout.nodes.find((n) => n.id === n1)!;
    const laidN2 = afterLayout.nodes.find((n) => n.id === n2)!;

    // Locked node must not move
    expect(laidLocked.position).toEqual({ x: 500, y: 500 });
    // Unlocked connected nodes in TB orientation should be separated vertically (n2 below n1)
    expect(laidN2.position.y).toBeGreaterThan(laidN1.position.y);

    // Enable continuousLayout and add a 3rd node + edge -> should auto-layout immediately
    (useProjectStore.getState() as unknown as Record<string, (...args: unknown[]) => void>).setDiagramContinuousLayout(diagramId, true);
    expect(useProjectStore.getState().nodes[diagramId].data.diagram?.continuousLayout).toBe(true);

    const n3 = useProjectStore.getState().addDiagramInnerNode(diagramId, {
      id: 'n3',
      type: 'shape',
      position: { x: 10, y: 10 },
      data: { label: 'Step 3' },
    })!;
    useProjectStore.getState().addDiagramInnerEdge(diagramId, {
      source: n2,
      target: n3,
      type: 'smoothstep',
    });

    const afterContinuous = useProjectStore.getState().nodes[diagramId].data.diagram!;
    const laidN2After = afterContinuous.nodes.find((n) => n.id === n2)!;
    const laidN3After = afterContinuous.nodes.find((n) => n.id === n3)!;
    expect(laidN3After.position.y).toBeGreaterThan(laidN2After.position.y);
    expect(afterContinuous.nodes.find((n) => n.id === lockedId)!.position).toEqual({ x: 500, y: 500 });
  });

  it('Slice 2: Pop-out Menu settings take immediate effect, delete triggers continuous re-layout, and DiagramAutoLayoutControls renders in Page header', () => {
    const store = useProjectStore.getState();
    const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 100, y: 100 }));
    const n1 = store.addDiagramInnerNode(diagramId, {
      id: 's1',
      type: 'shape',
      position: { x: 10, y: 10 },
      data: { label: 'A' },
    })!;
    const n2 = store.addDiagramInnerNode(diagramId, {
      id: 's2',
      type: 'shape',
      position: { x: 10, y: 10 },
      data: { label: 'B' },
    })!;
    store.addDiagramInnerEdge(diagramId, { source: n1, target: n2, type: 'smoothstep' });

    // Direction LR -> n2.x > n1.x immediately
    useProjectStore.getState().setDiagramOrientation(diagramId, 'LR');
    let doc = useProjectStore.getState().nodes[diagramId].data.diagram!;
    expect(doc.diagramOrientation).toBe('LR');
    const s1LR = doc.nodes.find((n) => n.id === n1)!;
    const s2LR = doc.nodes.find((n) => n.id === n2)!;
    expect(s2LR.position.x).toBeGreaterThan(s1LR.position.x);

    // Spacing spacious -> larger gap than compact
    useProjectStore.getState().setDiagramLayoutSpacing(diagramId, 'compact');
    const compactGap =
      useProjectStore.getState().nodes[diagramId].data.diagram!.nodes.find((n) => n.id === n2)!
        .position.x -
      useProjectStore.getState().nodes[diagramId].data.diagram!.nodes.find((n) => n.id === n1)!
        .position.x;

    useProjectStore.getState().setDiagramLayoutSpacing(diagramId, 'spacious');
    const spaciousGap =
      useProjectStore.getState().nodes[diagramId].data.diagram!.nodes.find((n) => n.id === n2)!
        .position.x -
      useProjectStore.getState().nodes[diagramId].data.diagram!.nodes.find((n) => n.id === n1)!
        .position.x;
    expect(spaciousGap).toBeGreaterThan(compactGap);

    // Connector routing & Line Jump take immediate effect
    useProjectStore.getState().setDiagramConnectorRouting(diagramId, 'bezier');
    useProjectStore.getState().setDiagramLineJumpsEnabled(diagramId, true);
    doc = useProjectStore.getState().nodes[diagramId].data.diagram!;
    expect(doc.connectorRouting).toBe('bezier');
    expect(doc.lineJumpsEnabled).toBe(true);
    expect(doc.edges[0].data?.routingType).toBe('bezier');
    expect(doc.edges[0].data?.jumpArc).toBe(true);

    // Continuous delete re-layout
    useProjectStore.getState().setDiagramContinuousLayout(diagramId, true);
    const n3 = useProjectStore.getState().addDiagramInnerNode(diagramId, {
      id: 's3',
      type: 'shape',
      position: { x: 10, y: 10 },
      data: { label: 'C' },
    })!;
    useProjectStore.getState().deleteDiagramSelection(diagramId, { nodeIds: [n1] });
    doc = useProjectStore.getState().nodes[diagramId].data.diagram!;
    expect(doc.nodes.some((n) => n.id === n1)).toBe(false);
    expect(doc.nodes.some((n) => n.id === n3)).toBe(true);

    // Flash duration constant is 1000ms
    expect(AUTO_LAYOUT_FLASH_MS).toBe(1000);

    // DiagramAutoLayoutControls renders active highlight when continuousLayout=true and all 5 Pop-out controls
    const controlsHtml = renderToStaticMarkup(
      React.createElement(DiagramAutoLayoutControls, {
        diagramPath: [diagramId],
        doc,
        isDark: true,
        variant: 'focus',
        initialMenuOpen: true,
      })
    );
    expect(controlsHtml).toContain('data-testid="focus-diagram-auto-layout"');
    expect(controlsHtml).toContain('data-auto-layout-active="true"');
    expect(controlsHtml).toContain('data-testid="diagram-auto-layout-popover"');
    expect(controlsHtml).toContain('data-testid="focus-diagram-line-jump-toggle"');
    expect(controlsHtml).toContain('data-testid="focus-diagram-edge-routing"');
    expect(controlsHtml).toContain('data-testid="focus-diagram-spacing"');
    expect(controlsHtml).toContain('data-testid="focus-diagram-continuous-checkbox"');
    expect(controlsHtml).toContain('data-testid="focus-diagram-direction"');

    // Page DiagramContainerBox header also renders Auto Layout button & Pop-out Menu trigger
    const hostNode = useProjectStore.getState().nodes[diagramId];
    const pageBoxHtml = renderToStaticMarkup(
      React.createElement(
        ReactFlowProvider,
        null,
        React.createElement(DiagramContainerBox, {
          node: hostNode,
          isOuterSelected: true,
          isDark: true,
          onResizeMouseDown: () => {},
        })
      )
    );
    expect(pageBoxHtml).toContain(`data-testid="diagram-auto-layout-${diagramId}"`);
    expect(pageBoxHtml).toContain(`data-testid="diagram-auto-layout-menu-btn-${diagramId}"`);
  });

  it('Slice 3: FocusDiagramModal renders full Page Toolbar on the left, DiagramViewportCanvas, and Focus Auto Layout controls', () => {
    const store = useProjectStore.getState();
    const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 100, y: 100 }));
    store.addDiagramInnerNode(diagramId, {
      id: 'inner-1',
      type: 'shape',
      position: { x: 40, y: 40 },
      data: { label: 'Focus Inner Node' },
    });
    store.setFocusedDiagramId(diagramId);

    const focusHtml = renderToStaticMarkup(React.createElement(FocusDiagramModal));
    expect(focusHtml).toContain('data-testid="focus-diagram-modal"');
    expect(focusHtml).toContain('data-diagram-viewport="true"');
    expect(focusHtml).toContain('data-testid="diagram-inner-node-inner-1"');
    expect(focusHtml).toContain('Focus Inner Node');

    // Full Page Toolbar tools present on the left
    expect(focusHtml).toContain('data-testid="tool-btn-select"');
    expect(focusHtml).toContain('data-testid="tool-btn-shape"');
    expect(focusHtml).toContain('data-testid="tool-btn-line"');
    expect(focusHtml).toContain('data-testid="tool-btn-text"');
    expect(focusHtml).toContain('data-testid="tool-btn-connect"');
    expect(focusHtml).toContain('data-testid="tool-btn-draw"');
    expect(focusHtml).toContain('data-testid="tool-btn-frame"');
    expect(focusHtml).toContain('data-testid="tool-btn-diagram"');
    expect(focusHtml).toContain('data-testid="tool-btn-mindmap"');
    expect(focusHtml).toContain('data-testid="tool-btn-image"');

    // Focus Auto Layout & Pop-out Menu trigger & Done button
    expect(focusHtml).toContain('data-testid="focus-diagram-auto-layout"');
    expect(focusHtml).toContain('data-testid="focus-diagram-auto-layout-menu-btn"');
    expect(focusHtml).toContain('data-testid="focus-diagram-done"');
  });
});
