/**
 * Ticket #97 follow-up: an object created directly on top of an expanded Frame (Page and every
 * Diagram scope) belongs to that Frame immediately, with the same rules as a drag-in
 * (innermost Frame by center, Frame-relative position, Z-Order above the Frame, folded excluded).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createStandaloneDiagramPayload } from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import type { NeuroNode } from '../src/types/index.ts';

const store = () => useProjectStore.getState();

beforeEach(() => {
  useProjectStore.getState().resetToSeed();
  useProjectStore.temporal.getState().clear();
});

describe('Page: creation on a Frame', () => {
  it('a node created over an expanded Frame becomes its child with a relative position', () => {
    const frameId = store().addNode({ type: 'frame', position: { x: 100, y: 100 }, width: 400, height: 300 });
    const id = store().addNode({ type: 'shape', position: { x: 150, y: 160 }, width: 100, height: 60 });
    const n = store().nodes[id];
    expect(n.parentId).toBe(frameId);
    expect(n.position).toEqual({ x: 50, y: 60 });
    expect(n.zIndex).toBeGreaterThan(store().nodes[frameId].zIndex ?? 0);
  });

  it('picks the innermost Frame', () => {
    const outer = store().addNode({ type: 'frame', position: { x: 0, y: 0 }, width: 600, height: 500 });
    const inner = store().addNode({ type: 'frame', position: { x: 100, y: 100 }, width: 300, height: 250 });
    expect(store().nodes[inner].parentId).toBe(outer);
    const id = store().addNode({ type: 'shape', position: { x: 150, y: 150 }, width: 100, height: 60 });
    expect(store().nodes[id].parentId).toBe(inner);
    expect(store().nodes[id].position).toEqual({ x: 50, y: 50 });
  });

  it('a folded Frame does not adopt', () => {
    const frameId = store().addNode({ type: 'frame', position: { x: 100, y: 100 }, width: 400, height: 300 });
    store().toggleFrameCollapse(frameId);
    const id = store().addNode({ type: 'shape', position: { x: 110, y: 105 }, width: 40, height: 20 });
    expect(store().nodes[id].parentId).toBeUndefined();
  });

  it('a node created away from any Frame stays at the root', () => {
    store().addNode({ type: 'frame', position: { x: 100, y: 100 }, width: 400, height: 300 });
    const id = store().addNode({ type: 'shape', position: { x: 900, y: 900 } });
    expect(store().nodes[id].parentId).toBeUndefined();
    expect(store().nodes[id].position).toEqual({ x: 900, y: 900 });
  });

  it('a connected node created over a Frame is adopted; Undo removes it in one step', () => {
    const frameId = store().addNode({ type: 'frame', position: { x: 100, y: 100 }, width: 400, height: 300 });
    const src = store().addNode({ type: 'shape', position: { x: 700, y: 100 } });
    useProjectStore.temporal.getState().clear();
    const { nodeId } = store().addConnectedNode(
      { type: 'shape', position: { x: 200, y: 200 }, width: 100, height: 60 },
      { source: src } as never
    );
    expect(store().nodes[nodeId].parentId).toBe(frameId);
    useProjectStore.temporal.getState().undo();
    expect(store().nodes[nodeId]).toBeUndefined();
  });

  it('Undo of a creation on a Frame removes the node in one step', () => {
    const frameId = store().addNode({ type: 'frame', position: { x: 100, y: 100 }, width: 400, height: 300 });
    useProjectStore.temporal.getState().clear();
    const id = store().addNode({ type: 'shape', position: { x: 150, y: 160 } });
    expect(store().nodes[id].parentId).toBe(frameId);
    useProjectStore.temporal.getState().undo();
    expect(store().nodes[id]).toBeUndefined();
    expect(store().nodes[frameId]).toBeTruthy();
  });
});

describe('Diagram: creation on a Frame', () => {
  const docNodes = (d: string): NeuroNode[] => store().nodes[d].data.diagram!.nodes;
  const seed = () => {
    const diagramId = store().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const frameId = store().addDiagramInnerNode(diagramId, {
      type: 'frame', position: { x: 100, y: 100 }, width: 400, height: 300,
    }) as string;
    return { diagramId, frameId };
  };

  it('an inner node created over an expanded Frame becomes its child', () => {
    const { diagramId, frameId } = seed();
    const id = store().addDiagramInnerNode(diagramId, {
      type: 'shape', position: { x: 150, y: 160 }, width: 100, height: 60,
    }) as string;
    const n = docNodes(diagramId).find((x) => x.id === id)!;
    expect(n.parentId).toBe(frameId);
    expect(n.position).toEqual({ x: 50, y: 60 });
  });

  it('a folded Frame does not adopt', () => {
    const { diagramId, frameId } = seed();
    store().toggleDiagramFrameFold(diagramId, frameId);
    const id = store().addDiagramInnerNode(diagramId, {
      type: 'shape', position: { x: 110, y: 105 }, width: 40, height: 20,
    }) as string;
    expect(docNodes(diagramId).find((x) => x.id === id)!.parentId).toBeUndefined();
  });

  it('a connected inner node created over a Frame is adopted; Undo removes it in one step', () => {
    const { diagramId, frameId } = seed();
    const src = store().addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 700, y: 100 } }) as string;
    useProjectStore.temporal.getState().clear();
    const res = store().addDiagramConnectedNode(
      diagramId,
      { type: 'shape', position: { x: 200, y: 200 }, width: 100, height: 60 },
      { source: src }
    )!;
    expect(docNodes(diagramId).find((x) => x.id === res.nodeId)!.parentId).toBe(frameId);
    useProjectStore.temporal.getState().undo();
    expect(docNodes(diagramId).find((x) => x.id === res.nodeId)).toBeUndefined();
  });
});
