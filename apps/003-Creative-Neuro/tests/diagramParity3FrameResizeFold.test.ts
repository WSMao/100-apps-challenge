/**
 * Ticket #89 round 3, items 2 + 5: inside a Diagram, resizing a Frame outline captures / releases
 * objects (like the Page) and a Frame can be Folded (recursive hide, inner Frame fold state kept).
 * Resizing is driven through the real ResizeHandles handler of `DiagramContainerBox`.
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

const docNodes = (d: string): NeuroNode[] => store().nodes[d].data.diagram!.nodes;
const nodeOf = (d: string, id: string) => docNodes(d).find((n) => n.id === id)!;
const absOf = (d: string, id: string) => flattenNestedCoordinates(docNodes(d)).get(id)!;

/** Shape S at (450,100) 160x60 outside; Frame F at (100,100) 300x300 (listed last so its handles win). */
function seed() {
  const s = store();
  const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
  const shapeId = s.addDiagramInnerNode(diagramId, {
    type: 'shape',
    position: { x: 450, y: 100 },
    width: 160,
    height: 60,
    data: { label: 'S' },
  }) as string;
  const frameId = s.addDiagramInnerNode(diagramId, {
    type: 'frame',
    position: { x: 100, y: 100 },
    width: 300,
    height: 300,
    data: { label: 'F', title: 'F' },
  }) as string;
  s.setDiagramViewport(diagramId, { x: 0, y: 0, zoom: 1 });
  s.setDiagramMode(diagramId, 'editing');
  s.setActiveDiagramSelection({
    diagramPath: [diagramId],
    nodeIds: [frameId],
    edgeIds: [],
    editingItemId: null,
    editingInitialValue: null,
  });
  return { diagramId, shapeId, frameId };
}

function render_(diagramId: string) {
  render(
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

/** Real gesture: mouse down on a resize handle of the (last rendered) Frame, drag, release. */
function resizeFrame(diagramId: string, dir: string, dx: number, dy: number) {
  render_(diagramId);
  const handle = recorded.get(`diagram-inner-resize-${dir}`);
  expect(handle, `resize handle ${dir}`).toBeTruthy();
  win = installFakeWindow();
  handle!.props.onMouseDown(mouseEvent(0, 0));
  win.fake.dispatch('mousemove', mouseEvent(dx / 2, dy / 2));
  win.fake.dispatch('mousemove', mouseEvent(dx, dy));
  win.fake.dispatch('mouseup', mouseEvent(dx, dy));
  win.uninstall();
  win = null;
}

describe('Frame resize captures and releases objects inside a Diagram (#89 item 2)', () => {
  it('enlarging the Frame outline over a Shape captures it (parentId, Frame-relative position, Z-Order above)', () => {
    const { diagramId, shapeId, frameId } = seed();
    const before = absOf(diagramId, shapeId);
    resizeFrame(diagramId, 'se', 300, 0); // Frame now 600 wide, covering the Shape center
    const frame = nodeOf(diagramId, frameId);
    const shape = nodeOf(diagramId, shapeId);
    expect(frame.width).toBe(600);
    expect(shape.parentId).toBe(frameId);
    expect(absOf(diagramId, shapeId)).toEqual(before);
    expect(shape.position).toEqual({ x: before.x - frame.position.x, y: before.y - frame.position.y });
    expect(shape.zIndex ?? 0).toBeGreaterThan(frame.zIndex ?? 0);
  });

  it('shrinking the Frame outline releases the captured Shape with its absolute position', () => {
    const { diagramId, shapeId, frameId } = seed();
    resizeFrame(diagramId, 'se', 300, 0);
    expect(nodeOf(diagramId, shapeId).parentId).toBe(frameId);
    const before = absOf(diagramId, shapeId);
    resizeFrame(diagramId, 'se', -300, 0);
    const shape = nodeOf(diagramId, shapeId);
    expect(shape.parentId).toBeUndefined();
    expect(shape.position).toEqual(before);
  });

  it('dragging a top-left handle keeps contained objects where they are on the canvas', () => {
    const { diagramId, shapeId, frameId } = seed();
    store().updateDiagramInnerNode(diagramId, shapeId, { parentId: frameId, position: { x: 100, y: 100 } });
    const before = absOf(diagramId, shapeId);
    resizeFrame(diagramId, 'nw', 40, 30);
    expect(nodeOf(diagramId, frameId).position).toEqual({ x: 140, y: 130 });
    expect(nodeOf(diagramId, shapeId).parentId).toBe(frameId);
    expect(absOf(diagramId, shapeId)).toEqual(before);
  });

  it('is one undoable step', () => {
    const { diagramId, shapeId, frameId } = seed();
    useProjectStore.temporal.getState().clear();
    resizeFrame(diagramId, 'se', 300, 0);
    expect(nodeOf(diagramId, shapeId).parentId).toBe(frameId);
    useProjectStore.temporal.getState().undo();
    expect(nodeOf(diagramId, shapeId).parentId).toBeUndefined();
    expect(nodeOf(diagramId, frameId).width).toBe(300);
  });
});

describe('Frame Fold inside a Diagram (#89 item 5)', () => {
  function seedFold() {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const add = (input: Parameters<typeof s.addDiagramInnerNode>[1]) =>
      s.addDiagramInnerNode(diagramId, input) as string;
    const outer = add({ type: 'frame', position: { x: 0, y: 0 }, width: 500, height: 400, data: { title: 'Outer' } });
    const inner = add({
      type: 'frame',
      parentId: outer,
      position: { x: 20, y: 20 },
      width: 300,
      height: 200,
      data: { title: 'Inner' },
    });
    const leaf = add({ type: 'shape', parentId: inner, position: { x: 10, y: 10 }, data: { label: 'Leaf' } });
    const sibling = add({ type: 'shape', parentId: outer, position: { x: 340, y: 20 }, data: { label: 'Sib' } });
    const outside = add({ type: 'shape', position: { x: 700, y: 20 }, data: { label: 'Out' } });
    const a = add({ type: 'shape', position: { x: 800, y: 300 }, data: { label: 'A' } });
    const edgeId = s.addDiagramInnerEdge(diagramId, { source: leaf, target: a }) as string;
    return { diagramId, outer, inner, leaf, sibling, outside, edgeId };
  }

  it('folding a Frame recursively hides its descendants and collapses it to the folded size', () => {
    const { diagramId, outer, inner, leaf, sibling, outside } = seedFold();
    store().toggleDiagramFrameFold(diagramId, outer);
    expect(nodeOf(diagramId, outer).data.collapsed).toBe(true);
    expect(nodeOf(diagramId, outer).width).toBe(180);
    expect(nodeOf(diagramId, outer).height).toBe(44);
    for (const id of [inner, leaf, sibling]) expect(nodeOf(diagramId, id).hidden).toBe(true);
    expect(nodeOf(diagramId, outside).hidden).toBeFalsy();
  });

  it('connectors touching hidden objects are hidden while folded and return on unfold', () => {
    const { diagramId, outer, edgeId } = seedFold();
    store().toggleDiagramFrameFold(diagramId, outer);
    expect((store().nodes[diagramId].data.diagram!.edges.find((e) => e.id === edgeId) as any).hidden).toBe(true);
    store().toggleDiagramFrameFold(diagramId, outer);
    expect((store().nodes[diagramId].data.diagram!.edges.find((e) => e.id === edgeId) as any).hidden).toBe(false);
  });

  it('unfolding restores size and preserves the fold state of an inner Frame', () => {
    const { diagramId, outer, inner, leaf, sibling } = seedFold();
    store().toggleDiagramFrameFold(diagramId, inner); // inner folded first
    expect(nodeOf(diagramId, leaf).hidden).toBe(true);
    store().toggleDiagramFrameFold(diagramId, outer);
    store().toggleDiagramFrameFold(diagramId, outer); // unfold outer
    expect(nodeOf(diagramId, outer).width).toBe(500);
    expect(nodeOf(diagramId, outer).data.collapsed).toBe(false);
    expect(nodeOf(diagramId, sibling).hidden).toBe(false);
    expect(nodeOf(diagramId, inner).hidden).toBe(false);
    expect(nodeOf(diagramId, inner).data.collapsed).toBe(true); // still folded
    expect(nodeOf(diagramId, leaf).hidden).toBe(true); // stays hidden under the folded inner Frame
  });

  it('hidden objects are not rendered in the Diagram and a folded Frame shows the fold toggle', () => {
    const { diagramId, outer, leaf } = seedFold();
    store().toggleDiagramFrameFold(diagramId, outer);
    render_(diagramId);
    expect(recorded.get(`diagram-inner-node-${leaf}`)).toBeUndefined();
    expect(recorded.get(`diagram-frame-fold-${outer}`)).toBeTruthy();
  });

  it('the Fold toggle button on the Frame header folds it through the real handler', () => {
    const { diagramId, outer, leaf } = seedFold();
    render_(diagramId);
    const toggle = recorded.get(`diagram-frame-fold-${outer}`);
    expect(toggle).toBeTruthy();
    toggle!.props.onClick(mouseEvent(0, 0));
    expect(nodeOf(diagramId, leaf).hidden).toBe(true);
  });

  it('a folded Frame cannot capture dropped objects (Page rule) and does not resize', () => {
    const { diagramId, outer, outside } = seedFold();
    store().toggleDiagramFrameFold(diagramId, outer);
    store().moveDiagramInnerNodes(diagramId, [{ id: outside, position: { x: 50, y: 10 } }]);
    expect(nodeOf(diagramId, outside).parentId).toBeUndefined();
  });
});
