/**
 * Ticket #89 follow-up (bug c): objects dragged into a Frame inside a Diagram are captured like on
 * the Page (parentId + Frame-relative position + Z-Order above the Frame), released when dragged
 * out, move with their Frame, survive Frame deletion, and render at their absolute position.
 * The drag is driven through the real inner-node `onMouseDown` handler of `DiagramContainerBox`.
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
import type { NeuroNode } from '../src/types/index.ts';
import { createStandaloneDiagramPayload, flattenNestedCoordinates } from '../src/engine/index.ts';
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

function renderDiagram(diagramId: string): string {
  return render(
    React.createElement(
      ReactFlowProvider,
      null,
      React.createElement(DiagramContainerBox, {
        node: store().nodes[diagramId],
        isOuterSelected: false,
        isDark: false,
        onResizeMouseDown: () => {},
      })
    )
  );
}

const docNodes = (diagramId: string): NeuroNode[] => store().nodes[diagramId].data.diagram!.nodes;
const nodeOf = (diagramId: string, id: string) => docNodes(diagramId).find((n) => n.id === id)!;
const absOf = (diagramId: string, id: string) => flattenNestedCoordinates(docNodes(diagramId)).get(id)!;

/** Seeds a Diagram with a 400x300 Frame at (100,100) and a free Shape at (600,100). */
function seed() {
  const s = store();
  const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
  const frameId = s.addDiagramInnerNode(diagramId, {
    type: 'frame',
    position: { x: 100, y: 100 },
    width: 400,
    height: 300,
    data: { label: 'F', title: 'F' },
  }) as string;
  const shapeId = s.addDiagramInnerNode(diagramId, {
    type: 'shape',
    position: { x: 600, y: 100 },
    width: 160,
    height: 60,
    data: { label: 'S' },
  }) as string;
  s.setDiagramViewport(diagramId, { x: 0, y: 0, zoom: 1 });
  s.setDiagramMode(diagramId, 'editing');
  s.setActiveDiagramSelection({
    diagramPath: [diagramId],
    nodeIds: [],
    edgeIds: [],
    editingItemId: null,
    editingInitialValue: null,
  });
  return { diagramId, frameId, shapeId };
}

/** Real gesture: mouse down on the inner node, drag by (dx, dy), release. */
function dragInnerNode(diagramId: string, nodeId: string, dx: number, dy: number) {
  renderDiagram(diagramId);
  const el = recorded.get(`diagram-inner-node-${nodeId}`);
  expect(el, `inner node ${nodeId} must be rendered`).toBeTruthy();
  const start = absOf(diagramId, nodeId);
  const sx = start.x + 20;
  const sy = start.y + 20;
  win = installFakeWindow();
  el!.props.onMouseDown(mouseEvent(sx, sy));
  win.fake.dispatch('mousemove', mouseEvent(sx + dx / 2, sy + dy / 2));
  win.fake.dispatch('mousemove', mouseEvent(sx + dx, sy + dy));
  win.fake.dispatch('mouseup', mouseEvent(sx + dx, sy + dy));
  win.uninstall();
  win = null;
}

describe('Frame containment inside a Diagram matches the Page (#89 bug c)', () => {
  it('dragging a Shape into a Frame captures it: parentId, Frame-relative position, Z-Order above the Frame', () => {
    const { diagramId, frameId, shapeId } = seed();
    dragInnerNode(diagramId, shapeId, -380, 50); // center lands inside the Frame
    const shape = nodeOf(diagramId, shapeId);
    const frame = nodeOf(diagramId, frameId);
    expect(shape.parentId).toBe(frameId);
    const abs = absOf(diagramId, shapeId);
    expect(abs.x).toBeCloseTo(600 - 380, -1);
    expect(abs.y).toBeCloseTo(100 + 50, -1);
    expect(shape.position.x).toBeCloseTo(abs.x - frame.position.x, 5);
    expect(shape.position.y).toBeCloseTo(abs.y - frame.position.y, 5);
    expect(shape.zIndex ?? 0).toBeGreaterThan(frame.zIndex ?? 0);
  });

  it('dragging a captured Shape back out releases it with its absolute position', () => {
    const { diagramId, frameId, shapeId } = seed();
    dragInnerNode(diagramId, shapeId, -380, 50);
    expect(nodeOf(diagramId, shapeId).parentId).toBe(frameId);
    dragInnerNode(diagramId, shapeId, 420, 0);
    const shape = nodeOf(diagramId, shapeId);
    expect(shape.parentId).toBeUndefined();
    expect(shape.position.x).toBeGreaterThan(560);
  });

  it('a captured Shape renders at its absolute position (Frame position + relative position)', () => {
    const { diagramId, frameId, shapeId } = seed();
    store().updateDiagramInnerNode(diagramId, shapeId, {
      parentId: frameId,
      position: { x: 30, y: 40 },
    });
    const html = renderDiagram(diagramId);
    const m = html.match(new RegExp(`data-testid="diagram-inner-node-${shapeId}"[^>]*style="([^"]*)"`));
    expect(m, 'inner node markup').toBeTruthy();
    expect(m![1]).toContain('left:130px');
    expect(m![1]).toContain('top:140px');
  });

  it('moving the Frame carries its captured objects (relative positions are untouched)', () => {
    const { diagramId, frameId, shapeId } = seed();
    dragInnerNode(diagramId, shapeId, -380, 50);
    const before = absOf(diagramId, shapeId);
    const rel = { ...nodeOf(diagramId, shapeId).position };
    // grab the Frame on an empty spot of its body (below the captured Shape)
    renderDiagram(diagramId);
    const frame = nodeOf(diagramId, frameId);
    const el = recorded.get(`diagram-inner-node-${frameId}`)!;
    win = installFakeWindow();
    el.props.onMouseDown(mouseEvent(frame.position.x + 20, frame.position.y + 250));
    win.fake.dispatch('mousemove', mouseEvent(frame.position.x + 20 + 100, frame.position.y + 250 + 60));
    win.fake.dispatch('mouseup', mouseEvent(frame.position.x + 20 + 100, frame.position.y + 250 + 60));
    const after = absOf(diagramId, shapeId);
    expect(nodeOf(diagramId, shapeId).parentId).toBe(frameId);
    expect(nodeOf(diagramId, shapeId).position).toEqual(rel);
    expect(after.x - before.x).toBeCloseTo(100, -1);
    expect(after.y - before.y).toBeCloseTo(60, -1);
  });

  it('a Frame cannot be dropped into its own descendant Frame (cycle prevention)', () => {
    const { diagramId, frameId } = seed();
    const inner = store().addDiagramInnerNode(diagramId, {
      type: 'frame',
      position: { x: 20, y: 20 },
      width: 160,
      height: 120,
      parentId: frameId,
      data: { label: 'Inner', title: 'Inner' },
    }) as string;
    store().moveDiagramInnerNodes(diagramId, [{ id: frameId, position: { x: 120, y: 120 } }]);
    expect(nodeOf(diagramId, frameId).parentId).not.toBe(inner);
    expect(nodeOf(diagramId, inner).parentId).toBe(frameId);
  });

  it('deleting a Frame keeps its content at the same absolute position', () => {
    const { diagramId, frameId, shapeId } = seed();
    store().updateDiagramInnerNode(diagramId, shapeId, {
      parentId: frameId,
      position: { x: 30, y: 40 },
    });
    const before = absOf(diagramId, shapeId);
    expect(before).toEqual({ x: 130, y: 140 });
    store().deleteDiagramSelection(diagramId, { nodeIds: [frameId] });
    const shape = nodeOf(diagramId, shapeId);
    expect(docNodes(diagramId).some((n) => n.id === frameId)).toBe(false);
    expect(shape.parentId).toBeUndefined();
    expect(shape.position).toEqual(before);
  });

  it('left-drag marquee selects a captured object by its absolute position', () => {
    const { diagramId, frameId, shapeId } = seed();
    store().updateDiagramInnerNode(diagramId, shapeId, {
      parentId: frameId,
      position: { x: 30, y: 40 }, // absolute (130,140)..(290,200)
    });
    renderDiagram(diagramId);
    const viewport = recorded.get('diagram-viewport')!;
    win = installFakeWindow();
    viewport.props.onMouseDown(mouseEvent(105, 125)); // empty spot inside the Frame body
    win.fake.dispatch('mousemove', mouseEvent(320, 230));
    win.fake.dispatch('mouseup', mouseEvent(320, 230));
    expect(store().activeDiagramSelection?.nodeIds).toContain(shapeId);
  });
});
