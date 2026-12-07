/**
 * Creative-Neuro TDD Test Suite — Issue #73
 * Covers:
 * - Topological sorting of canvas node output (ancestors before descendants)
 * - Dragged children (including Diagram and nested Frame) containment & Z-Order
 * - Cyclic parenting prevention
 * - Recursive Fold/Unfold preserving inner Frame collapsed state
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore, useActivePageNodes } from '../src/store/projectStore.ts';
import { applyFrameDropContainment } from '../src/utils/frameContainment.ts';

describe('Issue #73: Frame Drag-In Containment, Nesting & Recursive Fold', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
  });

  describe('Slice 1: Topological sorting of canvas node output', () => {
    it('useActivePageNodes outputs ancestors before descendants regardless of creation order', () => {
      const store = useProjectStore.getState();

      // Create child first, then innerFrame, then outerFrame (reverse order in activePage.nodeIds)
      const childId = store.addNode({
        type: 'shape',
        position: { x: 20, y: 20 },
        width: 120,
        height: 60,
        data: { label: 'Child First', layoutMode: 'manual' },
      });
      const innerFrameId = store.addNode({
        type: 'frame',
        position: { x: 40, y: 40 },
        width: 240,
        height: 180,
        data: { title: 'Inner Frame', layoutMode: 'manual' },
      });
      const outerFrameId = store.addNode({
        type: 'frame',
        position: { x: 100, y: 100 },
        width: 400,
        height: 300,
        data: { title: 'Outer Frame', layoutMode: 'manual' },
      });

      // Establish parentId relationships: child -> innerFrame -> outerFrame
      useProjectStore.setState((s) => {
        s.nodes[childId].parentId = innerFrameId;
        s.nodes[innerFrameId].parentId = outerFrameId;
      });

      const activeNodes = useActivePageNodes();
      const ids = activeNodes.map((n) => n.id);

      const outerIdx = ids.indexOf(outerFrameId);
      const innerIdx = ids.indexOf(innerFrameId);
      const childIdx = ids.indexOf(childId);

      expect(outerIdx).toBeGreaterThanOrEqual(0);
      expect(innerIdx).toBeGreaterThan(outerIdx);
      expect(childIdx).toBeGreaterThan(innerIdx);
    });
  });

  describe('Slice 2: Dragged children (Diagram & nested Frame) containment & Z-Order', () => {
    it('attaches dragged Diagram to Frame with relative coords and zIndex strictly higher than Frame', () => {
      const store = useProjectStore.getState();
      const frameId = store.addNode({
        type: 'frame',
        position: { x: 1000, y: 1000 },
        width: 500,
        height: 400,
        zIndex: 5,
        data: { title: 'Outer Frame', layoutMode: 'manual' },
      });
      const diagramId = store.addNode({
        type: 'diagram',
        position: { x: 1080, y: 1060 },
        width: 240,
        height: 160,
        zIndex: 1,
        data: { title: 'My Diagram', layoutMode: 'manual' },
      });

      useProjectStore.setState((s) => {
        applyFrameDropContainment(s.nodes, [s.nodes[diagramId]]);
      });

      const after = useProjectStore.getState();
      expect(after.nodes[diagramId].parentId).toBe(frameId);
      expect(after.nodes[diagramId].position).toEqual({ x: 80, y: 60 });
      expect(after.nodes[diagramId].zIndex!).toBeGreaterThan(after.nodes[frameId].zIndex!);
    });

    it('attaches dragged Frame (with its own child) to outer Frame and propagates Z-Order to descendants', () => {
      const store = useProjectStore.getState();
      const outerId = store.addNode({
        type: 'frame',
        position: { x: 1000, y: 1000 },
        width: 600,
        height: 500,
        zIndex: 10,
        data: { title: 'Outer', layoutMode: 'manual' },
      });
      const innerId = store.addNode({
        type: 'frame',
        position: { x: 1050, y: 1050 },
        width: 300,
        height: 220,
        zIndex: 0,
        data: { title: 'Inner', layoutMode: 'manual' },
      });
      const innerChildId = store.addNode({
        type: 'shape',
        position: { x: 30, y: 50 },
        width: 100,
        height: 50,
        zIndex: 1,
        parentId: innerId,
        data: { label: 'Inner Child', layoutMode: 'manual' },
      });

      useProjectStore.setState((s) => {
        applyFrameDropContainment(s.nodes, [s.nodes[innerId]]);
      });

      const after = useProjectStore.getState();
      expect(after.nodes[innerId].parentId).toBe(outerId);
      expect(after.nodes[innerId].position).toEqual({ x: 50, y: 50 });
      expect(after.nodes[innerId].zIndex!).toBeGreaterThan(after.nodes[outerId].zIndex!);
      expect(after.nodes[innerChildId].zIndex!).toBeGreaterThan(after.nodes[innerId].zIndex!);
    });

    it('drops node into deepest enclosing nested Frame using absolute coordinates', () => {
      const store = useProjectStore.getState();
      const outerId = store.addNode({
        type: 'frame',
        position: { x: 1000, y: 1000 },
        width: 600,
        height: 500,
        zIndex: 0,
        data: { title: 'Outer', layoutMode: 'manual' },
      });
      const innerId = store.addNode({
        type: 'frame',
        position: { x: 100, y: 80 }, // relative to outer -> abs (1100, 1080)
        width: 300,
        height: 220,
        zIndex: 1,
        parentId: outerId,
        data: { title: 'Inner', layoutMode: 'manual' },
      });
      // Shape dropped at abs (1140, 1120) -> center (1200, 1150) inside Inner (1100..1400, 1080..1300)
      const shapeId = store.addNode({
        type: 'shape',
        position: { x: 1140, y: 1120 },
        width: 120,
        height: 60,
        zIndex: 0,
        data: { label: 'Deep Child', layoutMode: 'manual' },
      });

      useProjectStore.setState((s) => {
        applyFrameDropContainment(s.nodes, [s.nodes[shapeId]]);
      });

      const after = useProjectStore.getState();
      expect(after.nodes[shapeId].parentId).toBe(innerId);
      expect(after.nodes[shapeId].position).toEqual({ x: 40, y: 40 });
      expect(after.nodes[shapeId].zIndex!).toBeGreaterThan(after.nodes[innerId].zIndex!);
    });

    it('captureNodesInFrame captures Diagram and nested Frame with elevated Z-Order', () => {
      const store = useProjectStore.getState();
      // Created last: objects created over an existing Frame already join it
      const diagramId = store.addNode({
        type: 'diagram',
        position: { x: 2040, y: 2040 },
        width: 200,
        height: 150,
        zIndex: 1,
        data: { title: 'Diag', layoutMode: 'manual' },
      });
      const innerFrameId = store.addNode({
        type: 'frame',
        position: { x: 2280, y: 2040 },
        width: 240,
        height: 200,
        zIndex: 0,
        data: { title: 'Inner', layoutMode: 'manual' },
      });
      const outerId = store.addNode({
        type: 'frame',
        position: { x: 2000, y: 2000 },
        width: 600,
        height: 500,
        zIndex: 4,
        data: { title: 'Outer', layoutMode: 'manual' },
      });

      const captured = useProjectStore.getState().captureNodesInFrame(outerId);
      expect(captured).toEqual(expect.arrayContaining([diagramId, innerFrameId]));

      const after = useProjectStore.getState();
      expect(after.nodes[diagramId].parentId).toBe(outerId);
      expect(after.nodes[diagramId].zIndex!).toBeGreaterThan(after.nodes[outerId].zIndex!);
      expect(after.nodes[innerFrameId].parentId).toBe(outerId);
      expect(after.nodes[outerId].zIndex!).toBeLessThan(after.nodes[innerFrameId].zIndex!);
    });
  });

  describe('Slice 3: Cyclic parenting prevention', () => {
    it('prevents dragging an outer Frame into itself or any of its descendant Frames', () => {
      const store = useProjectStore.getState();
      const outerId = store.addNode({
        type: 'frame',
        position: { x: 1000, y: 1000 },
        width: 500,
        height: 400,
        data: { title: 'Outer', layoutMode: 'manual' },
      });
      const innerId = store.addNode({
        type: 'frame',
        position: { x: 20, y: 20 },
        width: 400,
        height: 300,
        parentId: outerId,
        data: { title: 'Inner', layoutMode: 'manual' },
      });
      const grandInnerId = store.addNode({
        type: 'frame',
        position: { x: 20, y: 20 },
        width: 300,
        height: 200,
        parentId: innerId,
        data: { title: 'GrandInner', layoutMode: 'manual' },
      });

      // Even if outerId is dropped right on top of grandInnerId, it must not parent to itself/inner/grandInner
      useProjectStore.setState((s) => {
        applyFrameDropContainment(s.nodes, [s.nodes[outerId]]);
      });

      const after = useProjectStore.getState();
      expect(after.nodes[outerId].parentId).toBeUndefined();
      expect(after.nodes[innerId].parentId).toBe(outerId);
      expect(after.nodes[grandInnerId].parentId).toBe(innerId);

      // captureNodesInFrame on grandInnerId must not capture outerId or innerId
      const captured = useProjectStore.getState().captureNodesInFrame(grandInnerId);
      expect(captured).not.toContain(outerId);
      expect(captured).not.toContain(innerId);
      expect(useProjectStore.getState().nodes[outerId].parentId).toBeUndefined();
      expect(useProjectStore.getState().nodes[innerId].parentId).toBe(outerId);
    });
  });

  describe('Slice 4: Recursive Fold / Unfold preserving inner Frame collapsed state', () => {
    it('folds outer Frame recursively hiding all descendants and unfolds preserving inner Frame collapsed state', () => {
      const store = useProjectStore.getState();
      const outerId = store.addNode({
        type: 'frame',
        position: { x: 100, y: 100 },
        width: 600,
        height: 500,
        data: { title: 'Outer', layoutMode: 'manual', collapsed: false },
      });
      const expandedInnerId = store.addNode({
        type: 'frame',
        position: { x: 30, y: 50 },
        width: 240,
        height: 200,
        parentId: outerId,
        data: { title: 'Expanded Inner', layoutMode: 'manual', collapsed: false },
      });
      const expandedInnerChildId = store.addNode({
        type: 'shape',
        position: { x: 20, y: 50 },
        width: 100,
        height: 50,
        parentId: expandedInnerId,
        data: { label: 'Expanded Inner Child', layoutMode: 'manual' },
      });

      const collapsedInnerId = store.addNode({
        type: 'frame',
        position: { x: 300, y: 50 },
        width: 240,
        height: 200,
        parentId: outerId,
        data: { title: 'Collapsed Inner', layoutMode: 'manual', collapsed: false },
      });
      const collapsedInnerChildId = store.addNode({
        type: 'shape',
        position: { x: 20, y: 50 },
        width: 100,
        height: 50,
        parentId: collapsedInnerId,
        data: { label: 'Collapsed Inner Child', layoutMode: 'manual' },
      });

      const outsideId = store.addNode({
        type: 'shape',
        position: { x: 900, y: 100 },
        width: 100,
        height: 50,
        data: { label: 'Outside', layoutMode: 'manual' },
      });

      // Connect an edge from expandedInnerChild -> outside, and collapsedInnerChild -> outside
      const edge1 = store.addEdge({ source: expandedInnerChildId, target: outsideId });
      const edge2 = store.addEdge({ source: collapsedInnerChildId, target: outsideId });

      // First, collapse collapsedInnerId on its own
      useProjectStore.getState().toggleFrameCollapse(collapsedInnerId);
      let s = useProjectStore.getState();
      expect(s.nodes[collapsedInnerId].data.collapsed).toBe(true);
      expect(s.nodes[collapsedInnerChildId].hidden).toBe(true);
      expect((s.edges[edge2!] as any).hidden).toBe(true);

      // Now fold outerId
      useProjectStore.getState().toggleFrameCollapse(outerId);
      s = useProjectStore.getState();
      expect(s.nodes[outerId].data.collapsed).toBe(true);
      expect(s.nodes[expandedInnerId].hidden).toBe(true);
      expect(s.nodes[expandedInnerChildId].hidden).toBe(true);
      expect(s.nodes[collapsedInnerId].hidden).toBe(true);
      expect(s.nodes[collapsedInnerChildId].hidden).toBe(true);
      expect((s.edges[edge1!] as any).hidden).toBe(true);
      expect((s.edges[edge2!] as any).hidden).toBe(true);

      // Now unfold outerId
      useProjectStore.getState().toggleFrameCollapse(outerId);
      s = useProjectStore.getState();
      expect(s.nodes[outerId].data.collapsed).toBe(false);
      // Expanded inner & its child are restored
      expect(s.nodes[expandedInnerId].hidden).toBe(false);
      expect(s.nodes[expandedInnerChildId].hidden).toBe(false);
      expect((s.edges[edge1!] as any).hidden).toBe(false);
      // Collapsed inner is visible, but stays collapsed=true and its child stays hidden!
      expect(s.nodes[collapsedInnerId].hidden).toBe(false);
      expect(s.nodes[collapsedInnerId].data.collapsed).toBe(true);
      expect(s.nodes[collapsedInnerChildId].hidden).toBe(true);
      expect((s.edges[edge2!] as any).hidden).toBe(true);
    });
  });

  describe('Slice 6 (#91): drop parenting is by CENTER, so a child may legally overhang its Frame', () => {
    it('keeps a negative Frame-relative position (absolute position preserved) when only the center is inside', () => {
      const store = useProjectStore.getState();
      const outerId = store.addNode({
        type: 'frame',
        position: { x: 5350, y: 5080 },
        width: 560,
        height: 440,
        data: { title: 'Outer', layoutMode: 'manual' },
      });
      // Left edge 47px outside Outer, center (x=423) inside it.
      const innerId = store.addNode({
        type: 'frame',
        position: { x: 5303, y: 5250 },
        width: 240,
        height: 180,
        data: { title: 'Inner', layoutMode: 'manual' },
      });

      useProjectStore.setState((s) => {
        applyFrameDropContainment(s.nodes, [s.nodes[innerId]]);
      });

      const s = useProjectStore.getState();
      expect(s.nodes[innerId].parentId).toBe(outerId);
      expect(s.nodes[innerId].position).toEqual({ x: -47, y: 170 });
    });
  });

  describe('Slice 5: Nested Frame shrink-detach re-parents to enclosing ancestor Frame', () => {
    it('re-parents child to enclosing outer Frame when inner Frame shrinks past child center, or detaches to root if outside outer Frame too', () => {
      const store = useProjectStore.getState();
      const outerId = store.addNode({
        type: 'frame',
        position: { x: 100, y: 100 },
        width: 800,
        height: 600,
        data: { title: 'Outer', layoutMode: 'manual' },
      });
      const innerId = store.addNode({
        type: 'frame',
        position: { x: 50, y: 50 }, // abs (150, 150)
        width: 500,
        height: 400,
        parentId: outerId,
        data: { title: 'Inner', layoutMode: 'manual' },
      });
      // Child A: abs (150+350, 150+100) = (500, 250), center (560, 280) -> inside outer (100..900, 100..700), outside shrunk inner (150..350, 150..400)
      const childInsideOuterId = store.addNode({
        type: 'shape',
        position: { x: 350, y: 100 },
        width: 120,
        height: 60,
        parentId: innerId,
        data: { label: 'Inside Outer', layoutMode: 'manual' },
      });
      // Child B: abs (150+800, 150+100) = (950, 250), center (1010, 280) -> outside both inner and outer
      const childOutsideAllId = store.addNode({
        type: 'shape',
        position: { x: 800, y: 100 },
        width: 120,
        height: 60,
        parentId: innerId,
        data: { label: 'Outside All', layoutMode: 'manual' },
      });

      // Shrink inner Frame to 200x250
      useProjectStore.setState((s) => {
        s.nodes[innerId].width = 200;
        s.nodes[innerId].height = 250;
      });

      useProjectStore.getState().captureNodesInFrame(innerId);

      const after = useProjectStore.getState();
      // Child A re-parents to outerId with coords relative to outer (100, 100): (500-100, 250-100) = (400, 150)
      expect(after.nodes[childInsideOuterId].parentId).toBe(outerId);
      expect(after.nodes[childInsideOuterId].position).toEqual({ x: 400, y: 150 });

      // Child B detaches to root with absolute coords (950, 250)
      expect(after.nodes[childOutsideAllId].parentId).toBeUndefined();
      expect(after.nodes[childOutsideAllId].position).toEqual({ x: 950, y: 250 });
    });
  });
});
