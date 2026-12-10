/**
 * Creative-Neuro TDD Test Suite — Issue #43
 * Covers:
 * - Logical Group: ⌘G toggle, member selection/move/style, customizable group border & background Style (transparent by default)
 * - Z-Order: bringToFront, sendToBack, bringForward (up), sendBackward (down)
 * - Frame: distinct default background, auto-capture enclosed objects on resize, relative child movement, fold/unfold
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { computeSelectionBounds } from '../src/engine/interaction/selectionBounds.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import { resolveNodeStyle } from '../src/components/canvas/nodes/nodeStyleUtils.ts';

describe('Issue #43: Logical Group, Frame Auto-Capture & Fold, Style & Z-Order', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
  });

  describe('Slice 1: Logical Group ⌘G toggle & customizable Group Style', () => {
    it('⌘G toggles Logical Group membership (groups multi-selected nodes, then ungroups when already grouped)', () => {
      const store = useProjectStore.getState();
      const n1 = store.addNode({ position: { x: 100, y: 100 }, data: { label: 'G1', layoutMode: 'manual' } });
      const n2 = store.addNode({ position: { x: 300, y: 100 }, data: { label: 'G2', layoutMode: 'manual' } });

      store.setSelectedNodes([n1, n2]);

      // First ⌘G creates Logical Group
      const handledGroup = handleGlobalKeyDown({ key: 'g', metaKey: true });
      expect(handledGroup).toBe(true);

      const afterGroup = useProjectStore.getState();
      const gid = afterGroup.nodes[n1].groupId;
      expect(gid).toBeTruthy();
      expect(afterGroup.nodes[n2].groupId).toBe(gid);

      // Clicking/selecting any single member selects the whole group
      afterGroup.setSelectedNodes([]);
      useProjectStore.getState().setSelectedNodes([n1]);
      expect(useProjectStore.getState().selectedNodeIds).toEqual(expect.arrayContaining([n1, n2]));

      // Second ⌘G on the grouped selection ungroups them
      const handledUngroup = handleGlobalKeyDown({ key: 'g', metaKey: true });
      expect(handledUngroup).toBe(true);

      const afterUngroup = useProjectStore.getState();
      expect(afterUngroup.nodes[n1].groupId).toBeUndefined();
      expect(afterUngroup.nodes[n2].groupId).toBeUndefined();
    });

    it('Logical Group supports customizable border & background Style (transparent by default) and clears on ungroup', () => {
      const store = useProjectStore.getState();
      const n1 = store.addNode({ position: { x: 100, y: 100 }, data: { label: 'S1', layoutMode: 'manual' } });
      const n2 = store.addNode({ position: { x: 250, y: 100 }, data: { label: 'S2', layoutMode: 'manual' } });
      store.setSelectedNodes([n1, n2]);

      const gid = store.groupSelectedNodes();
      expect(gid).toBeTruthy();

      const activePageId = useProjectStore.getState().activePageId;
      // Transparent / unstyled by default
      expect(useProjectStore.getState().pages[activePageId].groupStyles?.[gid!]).toBeUndefined();

      // Apply custom group style
      useProjectStore.getState().setGroupStyle(gid!, {
        backgroundColor: 'rgba(59, 130, 246, 0.15)',
        borderColor: '#3b82f6',
        borderWidth: 2,
      });

      const styled = useProjectStore.getState().pages[activePageId].groupStyles?.[gid!];
      expect(styled).toEqual({
        backgroundColor: 'rgba(59, 130, 246, 0.15)',
        borderColor: '#3b82f6',
        borderWidth: 2,
      });

      // Ungrouping cleans up groupStyles entry
      useProjectStore.getState().ungroupNodes(gid!);
      expect(useProjectStore.getState().pages[activePageId].groupStyles?.[gid!]).toBeUndefined();
    });
  });

  describe('Slice 2: Z-Order controls (bringToFront, sendToBack, bringForward, sendBackward)', () => {
    it('bringForward and sendBackward step zIndex one layer at a time among page nodes', () => {
      const store = useProjectStore.getState();
      const n1 = store.addNode({ position: { x: 0, y: 0 }, zIndex: 1, data: { label: 'N1', layoutMode: 'manual' } });
      const n2 = store.addNode({ position: { x: 20, y: 20 }, zIndex: 2, data: { label: 'N2', layoutMode: 'manual' } });
      const n3 = store.addNode({ position: { x: 40, y: 40 }, zIndex: 3, data: { label: 'N3', layoutMode: 'manual' } });

      // Step n1 forward once: should be above n2, but still below n3
      store.bringForward(n1);
      let nodes = useProjectStore.getState().nodes;
      expect(nodes[n1].zIndex!).toBeGreaterThan(nodes[n2].zIndex!);
      expect(nodes[n1].zIndex!).toBeLessThan(nodes[n3].zIndex!);

      // Step n1 backward once: should be below n2 again
      useProjectStore.getState().sendBackward(n1);
      nodes = useProjectStore.getState().nodes;
      expect(nodes[n1].zIndex!).toBeLessThan(nodes[n2].zIndex!);
      expect(nodes[n2].zIndex!).toBeLessThan(nodes[n3].zIndex!);
    });

    it('bringForward works even when multiple nodes start with equal zIndex', () => {
      const store = useProjectStore.getState();
      const n1 = store.addNode({ position: { x: 0, y: 0 }, zIndex: 1, data: { label: 'N1', layoutMode: 'manual' } });
      const n2 = store.addNode({ position: { x: 20, y: 20 }, zIndex: 1, data: { label: 'N2', layoutMode: 'manual' } });

      store.bringForward(n1);
      const nodes = useProjectStore.getState().nodes;
      expect(nodes[n1].zIndex!).toBeGreaterThan(nodes[n2].zIndex!);
    });
  });

  describe('Slice 3: Frame distinct default background, auto-capture on resize & Fold/Unfold', () => {
    it('Frame has #ffffff default background in light mode, rgba(15, 23, 42, 0.55) in dark mode, and zIndex 0', () => {
      const store = useProjectStore.getState();
      store.setThemeMode('light');
      const lightFrameId = store.addNode({
        type: 'frame',
        position: { x: 100, y: 100 },
        width: 360,
        height: 260,
        data: { title: 'Light Frame', layoutMode: 'manual' },
      });

      const lightFrame = useProjectStore.getState().nodes[lightFrameId];
      expect(lightFrame.data.backgroundColor).toBe('#ffffff');
      expect(lightFrame.zIndex).toBe(0);

      useProjectStore.getState().setThemeMode('dark');
      const darkFrameId = useProjectStore.getState().addNode({
        type: 'frame',
        position: { x: 500, y: 100 },
        width: 360,
        height: 260,
        data: { title: 'Dark Frame', layoutMode: 'manual' },
      });

      const darkFrame = useProjectStore.getState().nodes[darkFrameId];
      expect(darkFrame.data.backgroundColor).toBe('rgba(15, 23, 42, 0.55)');
      expect(darkFrame.zIndex).toBe(0);
    });

    it('captureNodesInFrame automatically captures enclosed root objects and converts coordinates to relative', () => {
      const store = useProjectStore.getState();
      // Objects first, Frame last: an object created over an existing Frame already joins it
      const insideId = store.addNode({
        type: 'shape',
        position: { x: 1080, y: 1060 },
        width: 120,
        height: 60,
        data: { label: 'Inside', layoutMode: 'manual' },
      });
      const outsideId = store.addNode({
        type: 'shape',
        position: { x: 1700, y: 1700 },
        width: 120,
        height: 60,
        data: { label: 'Outside', layoutMode: 'manual' },
      });
      const frameId = store.addNode({
        type: 'frame',
        position: { x: 1000, y: 1000 },
        width: 400,
        height: 300,
        data: { title: 'Capture Frame', layoutMode: 'manual' },
      });

      const capturedIds = useProjectStore.getState().captureNodesInFrame(frameId);
      expect(capturedIds).toEqual([insideId]);

      const state = useProjectStore.getState();
      expect(state.nodes[insideId].parentId).toBe(frameId);
      // Relative to frame (1000, 1000) -> (80, 60)
      expect(state.nodes[insideId].position).toEqual({ x: 80, y: 60 });
      expect(state.nodes[outsideId].parentId).toBeUndefined();
    });

    it('toggleFrameCollapse folds Frame to 180x44, hides children, and unfolds cleanly', () => {
      const store = useProjectStore.getState();
      const frameId = store.addNode({
        type: 'frame',
        position: { x: 100, y: 100 },
        width: 380,
        height: 280,
        data: { title: 'Foldable Frame', layoutMode: 'manual' },
      });
      const childId = store.addNode({
        type: 'shape',
        position: { x: 40, y: 60 },
        parentId: frameId,
        data: { label: 'Child', layoutMode: 'manual' },
      });

      useProjectStore.getState().toggleFrameCollapse(frameId);
      let state = useProjectStore.getState();
      expect(state.nodes[frameId].data.collapsed).toBe(true);
      expect(state.nodes[frameId].width).toBe(180);
      expect(state.nodes[frameId].height).toBe(44);
      expect(state.nodes[childId].hidden).toBe(true);

      useProjectStore.getState().toggleFrameCollapse(frameId);
      state = useProjectStore.getState();
      expect(state.nodes[frameId].data.collapsed).toBe(false);
      expect(state.nodes[frameId].width).toBe(380);
      expect(state.nodes[frameId].height).toBe(280);
      expect(state.nodes[childId].hidden).toBe(false);
    });
  });

  describe('Slice 4: Node Style (fontSize, textAlign, opacity)', () => {
    it('updates fontSize, textAlign, and opacity via store actions and resolves them for node renderers', () => {
      const store = useProjectStore.getState();
      const shapeId = store.addNode({
        type: 'shape',
        position: { x: 100, y: 100 },
        data: { label: 'Styled Shape' },
      });
      const textId = store.addNode({
        type: 'text',
        position: { x: 300, y: 100 },
        data: { label: 'Styled Text' },
      });
      const frameId = store.addNode({
        type: 'frame',
        position: { x: 500, y: 100 },
        data: { label: 'Styled Frame', title: 'Styled Frame' },
      });
      const imageId = store.addNode({
        type: 'image',
        position: { x: 700, y: 100 },
        data: { label: 'Styled Image' },
      });

      // Single-node style update
      store.updateNodeData(shapeId, {
        fontSize: 18,
        textAlign: 'right',
        opacity: 0.5,
      });

      // Batch style update across multiple node types
      store.batchUpdateNodeData([textId, frameId, imageId], {
        fontSize: 24,
        textAlign: 'center',
        opacity: 0.75,
      });

      const state = useProjectStore.getState();
      expect(resolveNodeStyle(state.nodes[shapeId].data, { fontSize: 12, textAlign: 'center' })).toEqual({
        fontSize: 18,
        textAlign: 'right',
        verticalAlign: 'middle',
        opacity: 0.5,
      });
      expect(resolveNodeStyle(state.nodes[textId].data, { fontSize: 14, textAlign: 'left' })).toEqual({
        fontSize: 24,
        textAlign: 'center',
        verticalAlign: 'middle',
        opacity: 0.75,
      });
      expect(resolveNodeStyle(state.nodes[frameId].data, { fontSize: 12, textAlign: 'left' })).toEqual({
        fontSize: 24,
        textAlign: 'center',
        verticalAlign: 'middle',
        opacity: 0.75,
      });
      expect(resolveNodeStyle(state.nodes[imageId].data, { fontSize: 12, textAlign: 'center' })).toEqual({
        fontSize: 24,
        textAlign: 'center',
        verticalAlign: 'middle',
        opacity: 0.75,
      });

      // Falls back to nested data.style when top-level keys are absent, and clamps/defaults opacity
      expect(
        resolveNodeStyle(
          { label: 'Nested', style: { fontSize: 16, textAlign: 'left', opacity: 0.25 } },
          { fontSize: 12, textAlign: 'center' }
        )
      ).toEqual({
        fontSize: 16,
        textAlign: 'left',
        verticalAlign: 'middle',
        opacity: 0.25,
      });

      expect(resolveNodeStyle({ label: 'Default' }, { fontSize: 12, textAlign: 'center' })).toEqual({
        fontSize: 12,
        textAlign: 'center',
        verticalAlign: 'middle',
        opacity: 1,
      });
    });
  });

  describe('Slice 5: Frame Containment & Selection Bounds', () => {
    it('detaches Frame children when Frame shrinks and leaves their centers outside', () => {
      const store = useProjectStore.getState();
      const frameId = store.addNode({
        type: 'frame',
        position: { x: 100, y: 100 },
        width: 400,
        height: 300,
        data: { label: 'Frame' },
      });
      const insideChildId = store.addNode({
        type: 'shape',
        parentId: frameId,
        position: { x: 20, y: 40 },
        width: 100,
        height: 60,
        data: { label: 'Inside' },
      });
      const outsideAfterShrinkId = store.addNode({
        type: 'shape',
        parentId: frameId,
        position: { x: 280, y: 200 },
        width: 100,
        height: 60,
        data: { label: 'WillLeave' },
      });

      // Shrink Frame to 200x160 (absolute box [100..300] x [100..260])
      // insideChild center: (100+20+50, 100+40+30) = (170, 170) -> still inside
      // outsideAfterShrink center: (100+280+50, 100+200+30) = (430, 330) -> outside!
      useProjectStore.setState((s) => {
        s.nodes[frameId].width = 200;
        s.nodes[frameId].height = 160;
      });
      useProjectStore.getState().captureNodesInFrame(frameId);

      const after = useProjectStore.getState();
      expect(after.nodes[insideChildId].parentId).toBe(frameId);
      expect(after.nodes[insideChildId].position).toEqual({ x: 20, y: 40 });

      expect(after.nodes[outsideAfterShrinkId].parentId).toBeUndefined();
      expect(after.nodes[outsideAfterShrinkId].position).toEqual({ x: 380, y: 300 });
    });

    it('computes selectionBounds in absolute coordinates for multi-selected nodes inside a Frame', () => {
      // The pure function, not via Canvas.tsx: loading the whole Canvas inside the test took ~2.5s
      // and timed out (5s) when the full suite ran in parallel (#212).
      const frameNode = {
        id: 'f1',
        type: 'frame' as const,
        position: { x: 200, y: 150 },
        width: 400,
        height: 300,
        data: { label: 'Frame' },
      };
      const childA = {
        id: 'c1',
        type: 'shape' as const,
        parentId: 'f1',
        position: { x: 20, y: 30 },
        width: 100,
        height: 60,
        data: { label: 'A' },
      };
      const childB = {
        id: 'c2',
        type: 'shape' as const,
        parentId: 'f1',
        position: { x: 180, y: 120 },
        width: 120,
        height: 60,
        data: { label: 'B' },
      };

      const bounds = computeSelectionBounds([frameNode, childA, childB], ['c1', 'c2']);
      // Absolute A: [220..320] x [180..240]
      // Absolute B: [380..500] x [270..330]
      // With pad=12: x=208, y=168, width=304, height=174
      expect(bounds).not.toBeNull();
      expect(bounds!.x).toBe(208);
      expect(bounds!.y).toBe(168);
      expect(bounds!.width).toBe(304);
      expect(bounds!.height).toBe(174);
    });
  });

  describe('Slice 6: Frame Delete vs Delete with Content, Hover Preview & In-Group Editing', () => {
    it('deleteNodes([frameId]) deletes only the Frame and converts children back to absolute coordinates', () => {
      const store = useProjectStore.getState();
      const frameId = store.addNode({
        type: 'frame',
        position: { x: 300, y: 200 },
        width: 400,
        height: 300,
        data: { title: 'Parent Frame' },
      });
      const childId = store.addNode({
        type: 'shape',
        parentId: frameId,
        position: { x: 40, y: 60 },
        width: 120,
        height: 60,
        data: { label: 'Preserved Child' },
      });

      useProjectStore.getState().deleteNodes([frameId]);
      const after = useProjectStore.getState();
      expect(after.nodes[frameId]).toBeUndefined();
      expect(after.nodes[childId]).toBeDefined();
      expect(after.nodes[childId].parentId).toBeUndefined();
      expect(after.nodes[childId].position).toEqual({ x: 340, y: 260 });
    });

    it('deleteFrameWithContent(frameId) deletes both the Frame and all its children', () => {
      const store = useProjectStore.getState();
      const frameId = store.addNode({
        type: 'frame',
        position: { x: 300, y: 200 },
        width: 400,
        height: 300,
        data: { title: 'Parent Frame' },
      });
      const child1 = store.addNode({
        type: 'shape',
        parentId: frameId,
        position: { x: 40, y: 60 },
        data: { label: 'Child 1' },
      });
      const child2 = store.addNode({
        type: 'shape',
        parentId: frameId,
        position: { x: 200, y: 60 },
        data: { label: 'Child 2' },
      });
      const outsideId = store.addNode({
        type: 'shape',
        position: { x: 900, y: 900 },
        data: { label: 'Outside' },
      });

      useProjectStore.getState().deleteFrameWithContent(frameId);
      const after = useProjectStore.getState();
      expect(after.nodes[frameId]).toBeUndefined();
      expect(after.nodes[child1]).toBeUndefined();
      expect(after.nodes[child2]).toBeUndefined();
      expect(after.nodes[outsideId]).toBeDefined();
    });

    it('hoveredGroupId tracks hover preview without changing selection, and editingGroupId enables individual member selection until Escape or outside click', () => {
      const store = useProjectStore.getState();
      const n1 = store.addNode({ position: { x: 100, y: 100 }, data: { label: 'M1' } });
      const n2 = store.addNode({ position: { x: 260, y: 100 }, data: { label: 'M2' } });
      const outside = store.addNode({ position: { x: 600, y: 100 }, data: { label: 'Outside' } });

      store.setSelectedNodes([n1, n2]);
      const gid = store.groupSelectedNodes()!;
      expect(gid).toBeTruthy();

      // Clear selection, then hover preview
      useProjectStore.getState().setSelectedNodes([]);
      useProjectStore.getState().setHoveredGroupId(gid);
      expect(useProjectStore.getState().hoveredGroupId).toBe(gid);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([]);
      useProjectStore.getState().setHoveredGroupId(null);
      expect(useProjectStore.getState().hoveredGroupId).toBeNull();

      // Enter in-group editing mode
      useProjectStore.getState().setEditingGroupId(gid);
      useProjectStore.getState().setSelectedNodes([n1]);
      expect(useProjectStore.getState().editingGroupId).toBe(gid);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([n1]);

      // Switch to another group member individually
      useProjectStore.getState().setSelectedNodes([n2]);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([n2]);
      expect(useProjectStore.getState().editingGroupId).toBe(gid);

      // Escape exits in-group editing mode
      const escaped = handleGlobalKeyDown({ key: 'Escape' });
      expect(escaped).toBe(true);
      expect(useProjectStore.getState().editingGroupId).toBeNull();

      // Re-enter and exit by clicking outside the group
      useProjectStore.getState().setEditingGroupId(gid);
      useProjectStore.getState().setSelectedNodes([n1]);
      useProjectStore.getState().setSelectedNodes([outside]);
      expect(useProjectStore.getState().editingGroupId).toBeNull();
      expect(useProjectStore.getState().selectedNodeIds).toEqual([outside]);
    });
  });
});
