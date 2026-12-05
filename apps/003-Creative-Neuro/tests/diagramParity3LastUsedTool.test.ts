/**
 * Ticket #89 round 3, item 7: the last-used tool is ONE session-only value shared by the Page and
 * every Diagram scope; double-click spawning uses it everywhere.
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
import { buildUnifiedProjectPayload } from '../src/utils/exportUtils.ts';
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

function seedDiagram(): string {
  const id = store().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
  store().setDiagramViewport(id, { x: 0, y: 0, zoom: 1 });
  store().setDiagramMode(id, 'editing');
  store().setSelectedNodes([id]);
  return id;
}

function doubleClickEmptyCanvas(diagramId: string, x: number, y: number) {
  render(
    React.createElement(
      ReactFlowProvider,
      null,
      React.createElement(DiagramContainerBox, {
        node: store().nodes[diagramId],
        isOuterSelected: true,
        isDark: false,
        onResizeMouseDown: () => {},
      })
    )
  );
  recorded.get('diagram-viewport')!.props.onDoubleClick(mouseEvent(x, y));
}

describe('Last-used tool is one global value (#89 item 7)', () => {
  it('an object created inside a Diagram becomes the last-used tool for the Page too', () => {
    const d = seedDiagram();
    store().addDiagramInnerNode(d, { type: 'frame', position: { x: 10, y: 10 } });
    expect(store().lastCreatedNodeType).toBe('frame');
    const spawned = store().spawnNodeForLastCreatedType({ x: 400, y: 400 });
    expect(store().nodes[spawned].type).toBe('frame');
  });

  it('a Page-created object is what a double-click inside a Diagram spawns', () => {
    const d = seedDiagram();
    store().addNode({ type: 'text', position: { x: 600, y: 600 } });
    doubleClickEmptyCanvas(d, 200, 200);
    const inner = store().nodes[d].data.diagram!.nodes;
    expect(inner.map((n) => n.type)).toEqual(['text']);
  });

  it('the last Shape geometry is shared as well', () => {
    const d = seedDiagram();
    store().addDiagramInnerNode(d, {
      type: 'shape',
      position: { x: 0, y: 0 },
      data: { shapeType: 'diamond' },
    });
    expect(store().lastCreatedShapeType).toBe('diamond');
    const pageShape = store().addNode({
      type: 'shape',
      position: { x: 1, y: 1 },
      data: { shapeType: 'hexagon' },
    });
    expect(store().nodes[pageShape].data.shapeType).toBe('hexagon');
    expect(store().lastCreatedShapeType).toBe('hexagon');
  });

  it('is session only: never serialized into the .neuro.json payload', () => {
    const d = seedDiagram();
    store().addDiagramInnerNode(d, { type: 'frame', position: { x: 10, y: 10 } });
    expect(JSON.stringify(buildUnifiedProjectPayload())).not.toMatch(/lastCreated|lastUsedTool/);
  });
});
