import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import {
  duplicateNodesForOptDrag,
  constrainDeltaToDominantAxis,
} from '../src/components/canvas/hooks/useDragCoordinator.ts';

describe('Universal Object Operations: Cmd+Arrow Nudge & Opt+Drag Duplicate', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('Cmd + Arrow nudges unlocked selected nodes by 1px atomically and skips locked nodes', () => {
    const store = useProjectStore.getState();
    const id1 = store.addNode({
      type: 'shape',
      position: { x: 100, y: 200 },
      width: 120,
      height: 60,
      locked: false,
      data: { label: 'Unlocked', locked: false },
    });
    const id2 = store.addNode({
      type: 'shape',
      position: { x: 300, y: 200 },
      width: 120,
      height: 60,
      locked: true,
      data: { label: 'Locked', locked: true },
    });

    store.setSelectedNodes([id1, id2]);
    useProjectStore.temporal.getState().clear();

    const handledRight = handleGlobalKeyDown({
      key: 'ArrowRight',
      metaKey: true,
      shiftKey: false,
    });
    expect(handledRight).toBe(true);

    const afterRight = useProjectStore.getState();
    expect(afterRight.nodes[id1].position).toEqual({ x: 101, y: 200 });
    expect(afterRight.nodes[id2].position).toEqual({ x: 300, y: 200 });

    const handledUp = handleGlobalKeyDown({
      key: 'ArrowUp',
      metaKey: true,
      shiftKey: false,
    });
    expect(handledUp).toBe(true);
    expect(useProjectStore.getState().nodes[id1].position).toEqual({ x: 101, y: 199 });

    // Undo reverts ArrowUp
    useProjectStore.getState().undo();
    expect(useProjectStore.getState().nodes[id1].position).toEqual({ x: 101, y: 200 });

    // Undo reverts ArrowRight
    useProjectStore.getState().undo();
    expect(useProjectStore.getState().nodes[id1].position).toEqual({ x: 100, y: 200 });
  });

  it('Cmd + Shift + Arrow nudges unlocked selected nodes by 10px', () => {
    const store = useProjectStore.getState();
    const id1 = store.addNode({
      type: 'shape',
      position: { x: 50, y: 80 },
      width: 120,
      height: 60,
      locked: false,
      data: { label: 'Node 1', locked: false },
    });
    store.setSelectedNodes([id1]);

    const handledDown = handleGlobalKeyDown({
      key: 'ArrowDown',
      metaKey: true,
      shiftKey: true,
    });
    expect(handledDown).toBe(true);
    expect(useProjectStore.getState().nodes[id1].position).toEqual({ x: 50, y: 90 });

    const handledLeft = handleGlobalKeyDown({
      key: 'ArrowLeft',
      ctrlKey: true,
      shiftKey: true,
    });
    expect(handledLeft).toBe(true);
    expect(useProjectStore.getState().nodes[id1].position).toEqual({ x: 40, y: 90 });
  });

  it('duplicateNodesForOptDrag duplicates unlocked nodes & group members, leaves originals intact, and selects duplicates', () => {
    const store = useProjectStore.getState();
    const g1 = store.addNode({
      type: 'shape',
      position: { x: 100, y: 100 },
      width: 100,
      height: 50,
      groupId: 'grp-1',
      data: { label: 'G1', groupId: 'grp-1' },
    });
    const g2 = store.addNode({
      type: 'shape',
      position: { x: 250, y: 100 },
      width: 100,
      height: 50,
      groupId: 'grp-1',
      data: { label: 'G2', groupId: 'grp-1' },
    });

    store.setSelectedNodes([g1, g2]);
    const countBefore = Object.keys(useProjectStore.getState().nodes).length;

    const dupMap = duplicateNodesForOptDrag(g1);
    expect(Object.keys(dupMap)).toHaveLength(2);
    expect(dupMap[g1]).toBeDefined();
    expect(dupMap[g2]).toBeDefined();
    expect(dupMap[g1]).not.toBe(g1);
    expect(dupMap[g2]).not.toBe(g2);

    const after = useProjectStore.getState();
    expect(Object.keys(after.nodes).length).toBe(countBefore + 2);
    // Originals stay at starting positions
    expect(after.nodes[g1].position).toEqual({ x: 100, y: 100 });
    expect(after.nodes[g2].position).toEqual({ x: 250, y: 100 });
    // Duplicates start at same positions
    expect(after.nodes[dupMap[g1]].position).toEqual({ x: 100, y: 100 });
    expect(after.nodes[dupMap[g2]].position).toEqual({ x: 250, y: 100 });
    // Selection transferred to duplicates
    expect(after.selectedNodeIds).toEqual([dupMap[g1], dupMap[g2]]);
  });

  it('constrainDeltaToDominantAxis locks movement to horizontal or vertical axis', () => {
    expect(constrainDeltaToDominantAxis(45, 12)).toEqual({ dx: 45, dy: 0 });
    expect(constrainDeltaToDominantAxis(-30, 30)).toEqual({ dx: -30, dy: 0 });
    expect(constrainDeltaToDominantAxis(10, -55)).toEqual({ dx: 0, dy: -55 });
  });
});
