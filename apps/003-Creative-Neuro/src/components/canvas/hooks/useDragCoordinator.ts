/**
 * Creative-Neuro Canvas Subsystem - Node Drag & Frame Containment Coordinator Hook
 * Path: src/components/canvas/hooks/useDragCoordinator.ts
 *
 * Encapsulates:
 * 1. Node drag start: Zundo history pause & initial snapshot capture
 * 2. Node drag stop: Zundo resume, single atomic undo record push, Frame re-parenting & auto-growth
 * 3. Global drag cancel safety net: ensures temporal is never stuck paused if pointer drops
 */

import { useRef, useCallback, useEffect } from 'react';
import type { OnNodeDrag, Node } from '@xyflow/react';
import { useProjectStore } from '../../../store/useProjectStore.ts';
import { isNodeTypeSelectable } from '../../../store/slices/selectionSlice.ts';
import type { NeuroNode } from '../../../types/index.ts';
import { calculateFrameAutoGrowth } from '../../../engine/index.ts';

export function constrainDeltaToDominantAxis(
  dx: number,
  dy: number
): { dx: number; dy: number } {
  if (Math.abs(dx) >= Math.abs(dy)) {
    return { dx, dy: 0 };
  }
  return { dx: 0, dy };
}

export function duplicateNodesForOptDrag(
  primaryNodeId: string
): Record<string, string> {
  const state = useProjectStore.getState();
  const primaryNode = state.nodes[primaryNodeId];
  if (!primaryNode || primaryNode.locked || primaryNode.data?.locked) {
    return {};
  }

  const baseIds = state.selectedNodeIds.includes(primaryNodeId)
    ? [...state.selectedNodeIds]
    : [primaryNodeId];
  const targetIdSet = new Set<string>(baseIds);

  const activePage = state.pages[state.activePageId];
  const pageNodeIds = activePage?.nodeIds ?? Object.keys(state.nodes);

  // Expand to group members if dragging a non-editing group
  for (const id of [...targetIdSet]) {
    const sn = state.nodes[id];
    if (!sn) continue;
    const gid = sn.groupId || sn.data?.groupId;
    if (gid && state.editingGroupId !== gid) {
      for (const nid of pageNodeIds) {
        const other = state.nodes[nid];
        if (!other) continue;
        if (other.groupId === gid || other.data?.groupId === gid) {
          targetIdSet.add(nid);
        }
      }
    }
  }

  const unlockedIds = Array.from(targetIdSet).filter((id) => {
    const n = state.nodes[id];
    return n && !(n.locked || n.data?.locked);
  });

  if (unlockedIds.length === 0) return {};

  const idMap: Record<string, string> = {};
  const groupMap: Record<string, string> = {};
  const stamp = Date.now();

  unlockedIds.forEach((oldId, idx) => {
    idMap[oldId] = `node-${stamp}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
    const orig = state.nodes[oldId];
    const gid = orig?.groupId || orig?.data?.groupId;
    if (gid && state.editingGroupId !== gid && !groupMap[gid]) {
      groupMap[gid] = `group-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
    }
  });

  const newIds = unlockedIds.map((id) => idMap[id]);

  useProjectStore.setState((s) => {
    const page = s.pages[s.activePageId];
    for (const oldId of unlockedIds) {
      const orig = s.nodes[oldId];
      if (!orig) continue;
      const newId = idMap[oldId];
      const cloned: NeuroNode = JSON.parse(JSON.stringify(orig));
      cloned.id = newId;
      delete cloned.dragging;

      const origGid = cloned.groupId || cloned.data?.groupId;
      if (origGid && groupMap[origGid]) {
        cloned.groupId = groupMap[origGid];
        if (cloned.data) {
          cloned.data.groupId = groupMap[origGid];
        }
      }
      if (cloned.parentId && idMap[cloned.parentId]) {
        cloned.parentId = idMap[cloned.parentId];
      }

      s.nodes[newId] = cloned;
      if (page && !page.nodeIds.includes(newId)) {
        page.nodeIds.push(newId);
      }
    }
    s.selectedNodeIds = newIds;
    s.selectedEdgeIds = [];
  });

  return idMap;
}

export function useDragCoordinator() {
  const dragStartSnapshotRef = useRef<{
    project: any;
    boards: any;
    pages: any;
    nodes: Record<string, NeuroNode>;
    edges: any;
    activePageId: string;
  } | null>(null);
  const optDragMapRef = useRef<Record<string, string> | null>(null);
  const dragStartPositionsRef = useRef<Map<string, { x: number; y: number }>>(new Map());

  // 1. Drag Start: Pause Zundo and capture starting snapshot
  const handleNodeDragStart: OnNodeDrag = useCallback((event, node) => {
    const state = useProjectStore.getState();
    if (node) {
      const storeNode = state.nodes[node.id];
      if (isNodeTypeSelectable(storeNode?.type, state.selectionFilter)) {
        const gid = storeNode?.groupId || storeNode?.data?.groupId;
        if (gid && state.editingGroupId === gid) {
          if (!state.selectedNodeIds.includes(node.id)) {
            state.setSelectedNodes([node.id]);
            state.setSelectedEdges([]);
          }
        } else if (!state.selectedNodeIds.includes(node.id)) {
          state.setSelectedNodes([node.id]);
          state.setSelectedEdges([]);
        }
      }
    }
    const latestState = useProjectStore.getState();
    dragStartSnapshotRef.current = {
      project: latestState.project,
      boards: latestState.boards,
      pages: latestState.pages,
      nodes: JSON.parse(JSON.stringify(latestState.nodes)),
      edges: latestState.edges,
      activePageId: latestState.activePageId,
    };

    dragStartPositionsRef.current.clear();
    for (const id of latestState.selectedNodeIds) {
      const n = latestState.nodes[id];
      if (n) {
        dragStartPositionsRef.current.set(id, { x: n.position.x, y: n.position.y });
      }
    }
    if (node && latestState.nodes[node.id] && !dragStartPositionsRef.current.has(node.id)) {
      const n = latestState.nodes[node.id];
      dragStartPositionsRef.current.set(node.id, { x: n.position.x, y: n.position.y });
    }

    useProjectStore.temporal.getState().pause();
    useProjectStore.setState({ isDragging: true });

    const isAltHeld = Boolean((event as unknown as { altKey?: boolean })?.altKey);
    if (isAltHeld && node) {
      const idMap = duplicateNodesForOptDrag(node.id);
      if (Object.keys(idMap).length > 0) {
        optDragMapRef.current = idMap;
        const postDupState = useProjectStore.getState();
        for (const [oldId, newId] of Object.entries(idMap)) {
          const n = postDupState.nodes[newId] ?? postDupState.nodes[oldId];
          if (n) {
            dragStartPositionsRef.current.set(oldId, { x: n.position.x, y: n.position.y });
            dragStartPositionsRef.current.set(newId, { x: n.position.x, y: n.position.y });
          }
        }
      } else {
        optDragMapRef.current = null;
      }
    } else {
      optDragMapRef.current = null;
    }
  }, []);

  // 2. Drag Stop: Atomically record single historical step and re-parent frame containment
  const handleNodeDragStop = useCallback(
    (_event: unknown, _draggedNode: Node, allDraggedNodes?: Node[]) => {
      const activeOptMap = optDragMapRef.current;
      optDragMapRef.current = null;
      dragStartPositionsRef.current.clear();

      const rawDraggedList =
        allDraggedNodes && allDraggedNodes.length > 0
          ? allDraggedNodes
          : _draggedNode
          ? [_draggedNode]
          : [];

      const mappedDraggedList = activeOptMap
        ? rawDraggedList.map((dn) => {
            const dupId = activeOptMap[dn.id];
            return dupId ? { ...dn, id: dupId } : dn;
          })
        : rawDraggedList;

      // Expand to all group members if a group was dragged synchronously on first click-drag
      const preState = useProjectStore.getState();
      const draggedIdSet = new Set(mappedDraggedList.map((n) => n.id));
      const draggedNodesList = [...mappedDraggedList];
      for (const dn of mappedDraggedList) {
        const sn = preState.nodes[dn.id];
        const gid = sn?.groupId || sn?.data?.groupId;
        if (gid && preState.editingGroupId !== gid) {
          for (const other of Object.values(preState.nodes)) {
            if (
              !draggedIdSet.has(other.id) &&
              (other.groupId === gid || other.data?.groupId === gid) &&
              !(other.locked || other.data?.locked)
            ) {
              draggedIdSet.add(other.id);
              draggedNodesList.push(other as unknown as Node);
            }
          }
        }
      }

      const startSnapshot = dragStartSnapshotRef.current;
      dragStartSnapshotRef.current = null;

      try {
        useProjectStore.setState((state) => {
          state.isDragging = false;
          state.alignmentGuides = [];
          for (const node of Object.values(state.nodes)) {
            if (node && 'dragging' in node) {
              delete node.dragging;
            }
          }
          const currentNodes = Object.values(state.nodes);

          for (const dn of draggedNodesList) {
            const storeNode = state.nodes[dn.id];
            if (!storeNode) continue;

            delete storeNode.dragging;

            // 1. Frame container attachment check (exclude frame and macro diagram cards)
            if (dn.type !== 'frame' && dn.type !== 'diagram') {
              const frames = currentNodes.filter(
                (n) => n.type === 'frame' && n.id !== dn.id && !n.data?.collapsed
              );

              const oldParent = storeNode.parentId ? state.nodes[storeNode.parentId] : null;
              const currentRelOrAbsPos = storeNode.position ?? dn.position;
              const absPos = oldParent
                ? {
                    x: oldParent.position.x + currentRelOrAbsPos.x,
                    y: oldParent.position.y + currentRelOrAbsPos.y,
                  }
                : currentRelOrAbsPos;

              const nodeW = dn.width ?? storeNode.width ?? 160;
              const nodeH = dn.height ?? storeNode.height ?? 60;
              const nodeCenter = {
                x: absPos.x + nodeW / 2,
                y: absPos.y + nodeH / 2,
              };

              let matchedFrame: NeuroNode | null = null;
              for (const frame of frames) {
                const fw = frame.width ?? 360;
                const fh = frame.height ?? 260;
                if (
                  nodeCenter.x >= frame.position.x &&
                  nodeCenter.x <= frame.position.x + fw &&
                  nodeCenter.y >= frame.position.y &&
                  nodeCenter.y <= frame.position.y + fh
                ) {
                  matchedFrame = frame;
                  break;
                }
              }

              if (matchedFrame && storeNode.parentId !== matchedFrame.id) {
                // Attach to frame and convert position to relative coordinates
                storeNode.parentId = matchedFrame.id;
                storeNode.position = {
                  x: absPos.x - matchedFrame.position.x,
                  y: absPos.y - matchedFrame.position.y,
                };
                storeNode.zIndex = Math.max(storeNode.zIndex ?? 1, (matchedFrame.zIndex ?? 0) + 1);
                // Auto expand frame if near border
                const children = currentNodes.filter(
                  (n) => n.parentId === matchedFrame!.id
                );
                const newDims = calculateFrameAutoGrowth(
                  matchedFrame,
                  children,
                  storeNode.position,
                  { width: nodeW, height: nodeH },
                  40
                );
                const targetFrame = state.nodes[matchedFrame.id];
                if (targetFrame) {
                  targetFrame.width = newDims.width;
                  targetFrame.height = newDims.height;
                }
              } else if (!matchedFrame && storeNode.parentId) {
                // Detached from frame: convert relative position back to absolute
                storeNode.position = absPos;
                delete storeNode.parentId;
                delete storeNode.extent;
              }
            }
          }
        });

        // Check if positions actually changed compared to startSnapshot
        if (startSnapshot) {
          const currentState = useProjectStore.getState();
          const hasMoved =
            Boolean(activeOptMap) ||
            draggedNodesList.some((dn) => {
              const original = startSnapshot.nodes[dn.id];
              const current = currentState.nodes[dn.id];
              return (
                original &&
                current &&
                (original.position.x !== current.position.x ||
                  original.position.y !== current.position.y)
              );
            });

          if (hasMoved) {
            useProjectStore.temporal.setState((t) => {
              const pastStates = [...t.pastStates, startSnapshot];
              if (pastStates.length > 100) pastStates.shift();
              return {
                pastStates,
                futureStates: [],
              };
            });
          }
        }
      } finally {
        // Guarantee temporal tracking resumes cleanly
        useProjectStore.temporal.getState().resume();
      }
    },
    []
  );

  // Global drag safety net: ensures temporal is never stuck paused if pointer capture drops
  useEffect(() => {
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const handleGlobalDragCancel = () => {
      timerId = setTimeout(() => {
        const state = useProjectStore.getState();
        if (state.isDragging || dragStartSnapshotRef.current) {
          useProjectStore.setState((s) => {
            s.isDragging = false;
            s.alignmentGuides = [];
            for (const node of Object.values(s.nodes)) {
              if (node && 'dragging' in node) {
                delete node.dragging;
              }
            }
          });
          useProjectStore.temporal.getState().resume();
          dragStartSnapshotRef.current = null;
          optDragMapRef.current = null;
          dragStartPositionsRef.current.clear();
        }
      }, 0);
    };

    window.addEventListener('pointerup', handleGlobalDragCancel);
    window.addEventListener('mouseup', handleGlobalDragCancel);
    window.addEventListener('pointercancel', handleGlobalDragCancel);

    return () => {
      if (timerId) clearTimeout(timerId);
      window.removeEventListener('pointerup', handleGlobalDragCancel);
      window.removeEventListener('mouseup', handleGlobalDragCancel);
      window.removeEventListener('pointercancel', handleGlobalDragCancel);
    };
  }, []);

  return {
    handleNodeDragStart,
    handleNodeDragStop,
    optDragMapRef,
    dragStartPositionsRef,
  };
}

