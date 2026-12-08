/**
 * #94 (a): dragging a Diagram-inner Connector's geometry handle is ONE Undo step (like a Page drag),
 * not one entry per mousemove. Driven through the real rendered handle's onMouseDown handler.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('react/jsx-dev-runtime', async (importOriginal) =>
  (await import('./helpers/gestureHarness.ts')).wrapJsxDevRuntime(await importOriginal<any>())
);
vi.mock('react/jsx-runtime', async (importOriginal) =>
  (await import('./helpers/gestureHarness.ts')).wrapJsxRuntime(await importOriginal<any>())
);

import React from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { createStandaloneDiagramPayload } from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { DiagramContainerBox } from '../src/components/diagram/DiagramViewportCanvas.tsx';
import { installFakeWindow, mouseEvent, recorded, render } from './helpers/gestureHarness.ts';

const store = () => useProjectStore.getState();
let win: ReturnType<typeof installFakeWindow> | null = null;
afterEach(() => {
  win?.uninstall();
  win = null;
});
beforeEach(() => {
  useProjectStore.getState().resetToSeed();
  useProjectStore.temporal.getState().clear();
});

function seed() {
  const s = store();
  const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
  const a = s.addDiagramInnerNode(diagramId, {
    type: 'shape', position: { x: 0, y: 0 }, width: 160, height: 60, data: { label: 'A' },
  }) as string;
  const b = s.addDiagramInnerNode(diagramId, {
    type: 'shape', position: { x: 400, y: 200 }, width: 160, height: 60, data: { label: 'B' },
  }) as string;
  const edgeId = s.addDiagramInnerEdge(diagramId, {
    source: a, target: b, type: 'bezier', data: { routingType: 'bezier' },
  } as any) as string;
  s.setDiagramViewport(diagramId, { x: 0, y: 0, zoom: 1 });
  s.setDiagramMode(diagramId, 'editing');
  s.setActiveDiagramSelection({
    diagramPath: [diagramId], nodeIds: [], edgeIds: [edgeId], editingItemId: null, editingInitialValue: null,
  });
  useProjectStore.temporal.getState().clear();
  return { diagramId, edgeId };
}

const edgeOf = (d: string, id: string) => store().nodes[d].data.diagram!.edges.find((e) => e.id === id)!;

describe('Diagram Connector geometry drag (#94 a)', () => {
  it('many mousemoves while dragging a control handle land as exactly one Undo step', () => {
    const { diagramId, edgeId } = seed();
    render(
      React.createElement(ReactFlowProvider, null,
        React.createElement(DiagramContainerBox, {
          node: store().nodes[diagramId], isOuterSelected: false, isDark: false, onResizeMouseDown: () => {},
        }))
    );
    const handle = recorded.get(`mindmap-edge-bezier-c1-${edgeId}`);
    expect(handle, 'bezier control handle rendered').toBeTruthy();
    const before = edgeOf(diagramId, edgeId).data?.geometry?.controlPoint1;
    win = installFakeWindow();
    handle!.props.onMouseDown(mouseEvent(0, 0));
    for (const x of [10, 20, 30, 40, 50]) win.fake.dispatch('mousemove', mouseEvent(x, x));
    win.fake.dispatch('mouseup', mouseEvent(50, 50));
    win.uninstall();
    win = null;

    const moved = edgeOf(diagramId, edgeId).data?.geometry?.controlPoint1;
    expect(moved).toBeTruthy();
    expect(moved).not.toEqual(before);
    expect(useProjectStore.temporal.getState().pastStates.length).toBe(1);

    useProjectStore.temporal.getState().undo();
    expect(edgeOf(diagramId, edgeId).data?.geometry?.controlPoint1).toEqual(before);
  });
});
