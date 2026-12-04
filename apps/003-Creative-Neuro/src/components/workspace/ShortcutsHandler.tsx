/**
 * Creative-Neuro Phase 1 All-in-One Web MVP
 * Global Keyboard Shortcuts Listener & Fast Brainstorming Controller
 *
 * Supported Shortcuts:
 * - `Tab`: Spawn child node to the right of selected node using `findCollisionFreePosition` + auto-connect edge
 * - `Enter`: Spawn sibling node below selected node sharing the same parent edge (or below if root)
 * - `Alt/Option + ArrowUp/Down/Left/Right`: Spawn connected node in the specified direction
 * - `Cmd/Ctrl + Z`: Undo via Zundo temporal store
 * - `Cmd/Ctrl + Shift + Z` or `Cmd/Ctrl + Y`: Redo via Zundo temporal store
 * - `Delete` / `Backspace`: Delete selected nodes and edges (when not typing in inputs/CodeMirror)
 * - `Escape`: Exit focused diagram mode (`setFocusedDiagramId(null)`) or reset tool mode to `select`
 * - `V`, `R`, `T`, `C`, `P`, `F`, `D`: Quick tool mode switching
 */

import React, { useEffect } from 'react';
import type { NeuroNode, NeuroEdge, ToolMode, EdgeRoutingType } from '../../types/index.ts';

let lastPointerPos: { x: number; y: number } | null = null;
import { useProjectStore } from '../../store/projectStore.ts';
import {
  findCollisionFreePosition,
  findSiblingPosition,
  navigateMindMapSelection,
  resolveDiagramByPath,
  resolveMindMapByPath,
  type PlacementDirection,
} from '../../engine/index.ts';

let lastMindMapFrameEnter: { nodeId: string; timestamp: number } | null = null;

export type MindMapInnerTool =
  | 'select'
  | 'text'
  | 'shape'
  | 'connect'
  | 'image'
  | 'diagram'
  | 'mindmap';

export interface MindMapToolEventDetail {
  mindmapId: string;
  tool: MindMapInnerTool;
}

type MindMapToolListener = (detail: MindMapToolEventDetail) => void;
const mindMapToolListeners = new Set<MindMapToolListener>();

export function subscribeMindMapTool(listener: MindMapToolListener): () => void {
  mindMapToolListeners.add(listener);
  return () => {
    mindMapToolListeners.delete(listener);
  };
}

export function dispatchMindMapTool(mindmapId: string, tool: MindMapInnerTool): void {
  const detail: MindMapToolEventDetail = { mindmapId, tool };
  mindMapToolListeners.forEach((fn) => fn(detail));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('creative-neuro:mindmap-tool', { detail }));
  }
}

const MINDMAP_TOOL_KEY_MAP: Record<string, MindMapInnerTool> = {
  v: 'select',
  r: 'shape',
  t: 'text',
  c: 'connect',
  i: 'image',
  d: 'diagram',
  m: 'mindmap',
};

export function resolveMindMapToolShortcut(key: string): MindMapInnerTool | null {
  return MINDMAP_TOOL_KEY_MAP[key.toLowerCase()] ?? null;
}

export function handleActiveMindMapKeyDown(e: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  preventDefault?: () => void;
  stopPropagation?: () => void;
}): boolean {
  const state = useProjectStore.getState();
  const sel = state.activeMindMapSelection;
  if (!sel || sel.mindmapPath.length === 0) return false;

  const resolved = resolveMindMapByPath(state.nodes, sel.mindmapPath);
  if (!resolved || resolved.doc.mode === 'reading') return false;

  const isMod = Boolean(e.metaKey || e.ctrlKey);

  // Cmd/Ctrl + Arrow nudges selected inner MindMap nodes by 1px (or 10px with Shift)
  if (
    isMod &&
    !e.altKey &&
    ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) &&
    sel.nodeIds.length > 0 &&
    !sel.editingItemId
  ) {
    e.preventDefault?.();
    e.stopPropagation?.();
    const step = e.shiftKey ? 10 : 1;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    state.nudgeMindMapInnerNodes(sel.mindmapPath, sel.nodeIds, dx, dy);
    return true;
  }

  if (isMod || e.altKey) return false;

  if (sel.editingItemId) {
    if (e.key === 'Escape') {
      e.preventDefault?.();
      e.stopPropagation?.();
      state.setActiveMindMapSelection({
        ...sel,
        editingItemId: null,
        editingInitialValue: null,
      });
      return true;
    }
    return false;
  }

  if (e.key === 'Tab' && !e.shiftKey && sel.nodeIds.length === 1) {
    e.preventDefault?.();
    e.stopPropagation?.();
    const childId = state.addMindMapChild(sel.mindmapPath, sel.nodeIds[0]);
    if (childId) {
      state.setActiveMindMapSelection({
        ...sel,
        nodeIds: [childId],
        edgeIds: [],
        summaryIds: [],
        boundaryIds: [],
        editingItemId: null,
        editingInitialValue: null,
      });
    }
    return true;
  }

  if (e.key === 'Enter' && !e.shiftKey && sel.nodeIds.length === 1) {
    e.preventDefault?.();
    e.stopPropagation?.();
    const sibId = state.addMindMapSibling(sel.mindmapPath, sel.nodeIds[0]);
    if (sibId) {
      state.setActiveMindMapSelection({
        ...sel,
        nodeIds: [sibId],
        edgeIds: [],
        summaryIds: [],
        boundaryIds: [],
        editingItemId: null,
        editingInitialValue: null,
      });
    }
    return true;
  }

  if (
    (e.key === ' ' || e.key === 'F2' || (e.key === 'Enter' && e.shiftKey)) &&
    sel.nodeIds.length === 1
  ) {
    const targetNode = resolved.doc.nodes.find((n) => n.id === sel.nodeIds[0]);
    if (targetNode && targetNode.type !== 'diagram' && targetNode.type !== 'mindmap' && targetNode.type !== 'image') {
      e.preventDefault?.();
      e.stopPropagation?.();
      state.setActiveMindMapSelection({
        ...sel,
        editingItemId: sel.nodeIds[0],
        editingInitialValue: e.key === ' ' ? ' ' : null,
      });
      return true;
    }
  }

  if (
    ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) &&
    !e.shiftKey &&
    sel.nodeIds.length === 1
  ) {
    e.preventDefault?.();
    e.stopPropagation?.();
    const nextId = navigateMindMapSelection(
      resolved.doc,
      sel.nodeIds[0],
      e.key as 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'
    );
    if (nextId) {
      state.setActiveMindMapSelection({
        ...sel,
        nodeIds: [nextId],
        edgeIds: [],
        summaryIds: [],
        boundaryIds: [],
        editingItemId: null,
        editingInitialValue: null,
      });
    }
    return true;
  }

  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (
      sel.nodeIds.length > 0 ||
      sel.edgeIds.length > 0 ||
      sel.summaryIds.length > 0 ||
      sel.boundaryIds.length > 0
    ) {
      e.preventDefault?.();
      e.stopPropagation?.();
      state.deleteMindMapSelection(sel.mindmapPath, {
        nodeIds: sel.nodeIds,
        edgeIds: sel.edgeIds,
        summaryIds: sel.summaryIds,
        boundaryIds: sel.boundaryIds,
        deleteSubtree: true,
      });
      return true;
    }
  }

  // Direct Type-to-Edit & IME composition on a single selected text-editable inner MindMap node
  if (sel.nodeIds.length === 1) {
    const targetNode = resolved.doc.nodes.find((n) => n.id === sel.nodeIds[0]);
    if (targetNode && targetNode.type !== 'diagram' && targetNode.type !== 'mindmap' && targetNode.type !== 'image') {
      const isIme =
        e.key === 'Process' ||
        Boolean(e.isComposing) ||
        e.keyCode === 229 ||
        /[^\x00-\x7F]/.test(e.key);
      if (isIme) {
        state.setActiveMindMapSelection({
          ...sel,
          editingItemId: targetNode.id,
          editingInitialValue: '',
        });
        return true;
      }
      if (e.key.length === 1) {
        e.preventDefault?.();
        state.setActiveMindMapSelection({
          ...sel,
          editingItemId: targetNode.id,
          editingInitialValue: e.key,
        });
        return true;
      }
    }
  } else if (sel.nodeIds.length === 0 && !isMod && !e.altKey && !e.shiftKey) {
    const mappedTool = resolveMindMapToolShortcut(e.key);
    if (mappedTool) {
      const targetMmId = sel.mindmapPath[sel.mindmapPath.length - 1];
      if (targetMmId) {
        e.preventDefault?.();
        dispatchMindMapTool(targetMmId, mappedTool);
        return true;
      }
    }
  }

  return false;
}

/**
 * Checks whether the keyboard event originated inside an editable text field or CodeMirror editor.
 */
function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  if (target.getAttribute?.('data-mindmap-ime-proxy') === 'true') {
    return false;
  }
  const tagName = target.tagName.toLowerCase();
  if (tagName === 'input' || tagName === 'textarea' || tagName === 'select') {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  if (target.closest('.cm-editor') || target.closest('[contenteditable="true"]')) {
    return true;
  }
  return false;
}

/**
 * Spawns a child node from the target/selected node in `lastDirection` (defaulting to 'right').
 * Automatically connects an edge from source to target with matching handles,
 * and updates selection to the newly created child node.
 */
export function spawnChildNode(sourceNodeId?: string, label: string = 'Child Node'): string | null {
  const state = useProjectStore.getState();
  const targetId = sourceNodeId || state.selectedNodeIds[0];
  if (!targetId) return null;

  const targetNode = state.nodes[targetId];
  if (!targetNode) return null;

  const activePage = state.pages[state.activePageId];
  const existingNodes: NeuroNode[] = activePage
    ? activePage.nodeIds
        .map((id) => state.nodes[id])
        .filter((n): n is NeuroNode => Boolean(n))
    : Object.values(state.nodes);

  // Inherit last directional spawn orientation (defaults to 'right')
  const direction: PlacementDirection = state.lastDirection || 'right';
  const newPos = findCollisionFreePosition(targetNode, direction, existingNodes);

  const handlePairs: Record<
    PlacementDirection,
    { sourceHandle: string; targetHandle: string }
  > = {
    top: { sourceHandle: 'top', targetHandle: 'bottom' },
    bottom: { sourceHandle: 'bottom', targetHandle: 'top' },
    left: { sourceHandle: 'left', targetHandle: 'right' },
    right: { sourceHandle: 'right', targetHandle: 'left' },
  };

  const { sourceHandle, targetHandle } = handlePairs[direction];

  const pageEdges: NeuroEdge[] = activePage
    ? activePage.edgeIds
        .map((id) => state.edges[id])
        .filter((e): e is NeuroEdge => Boolean(e))
    : Object.values(state.edges);
  const incomingEdge = pageEdges.find((e) => e.target === targetNode.id);
  const routingType = incomingEdge?.type || (state.defaultEdgeRoutingType || 'smoothstep');
  const edgeColor = incomingEdge?.data?.color;
  const strokeWidth = incomingEdge?.data?.strokeWidth;

  const { nodeId: newChildId } = state.addConnectedNode(
    {
      type: 'shape',
      position: newPos,
      width: targetNode.width ?? 160,
      height: targetNode.height ?? 60,
      parentId: targetNode.parentId,
      extent: targetNode.extent,
      locked: false,
      data: {
        label,
        shapeType: targetNode.data.shapeType || 'rounded',
        locked: false,
        backgroundColor: targetNode.data.backgroundColor,
        borderColor: targetNode.data.borderColor,
        borderWidth: targetNode.data.borderWidth,
        color: targetNode.data.color,
      },
    },
    {
      source: targetNode.id,
      target: '',
      sourceHandle,
      targetHandle,
      type: routingType,
      data: {
        color: edgeColor,
        strokeWidth: strokeWidth,
      },
    }
  );

  // Switch selection to new child node for immediate typing & continuous tree branching
  state.setSelectedNodes([newChildId]);

  return newChildId;
}

/**
 * Spawns a sibling node:
 * Finds the parent node of the current node, and connects the new sibling to that parent.
 * The geometric candidate position is anchored to targetNode (the selected node) using findSiblingPosition.
 * If the current node has no parent (e.g. root node), spawns a child node (Main Topic) connected to targetNode.
 * Automatically updates selection to the newly created sibling node.
 */
export function spawnSiblingNode(sourceNodeId?: string, label: string = 'Sibling Node'): string | null {
  const state = useProjectStore.getState();
  const targetId = sourceNodeId || state.selectedNodeIds[0];
  if (!targetId) return null;

  const targetNode = state.nodes[targetId];
  if (!targetNode) return null;

  const activePage = state.pages[state.activePageId];
  const pageEdges: NeuroEdge[] = activePage
    ? activePage.edgeIds
        .map((id) => state.edges[id])
        .filter((e): e is NeuroEdge => Boolean(e))
    : Object.values(state.edges);

  // 1. Find parent node of current node
  const parentEdge = pageEdges.find((e) => e.target === targetNode.id);
  const parentNode = parentEdge ? state.nodes[parentEdge.source] : null;

  // 2. Root Node (No Parent) Handling:
  // If !parentNode || !parentEdge, spawn a child node (Main Topic) connected to targetNode
  if (!parentNode || !parentEdge) {
    return spawnChildNode(targetNode.id, 'Main Topic');
  }

  // 3. Determine branch direction
  let branchDir: PlacementDirection = state.lastDirection || 'right';
  if (
    parentEdge.sourceHandle &&
    ['left', 'right', 'top', 'bottom'].includes(parentEdge.sourceHandle)
  ) {
    branchDir = parentEdge.sourceHandle as PlacementDirection;
  } else if (parentNode) {
    const dx = targetNode.position.x - parentNode.position.x;
    const dy = targetNode.position.y - parentNode.position.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      if (Math.abs(dx) >= Math.abs(dy)) {
        branchDir = dx < 0 ? 'left' : 'right';
      } else {
        branchDir = dy < 0 ? 'top' : 'bottom';
      }
    }
  }

  const existingNodes: NeuroNode[] = activePage
    ? activePage.nodeIds
        .map((id) => state.nodes[id])
        .filter((n): n is NeuroNode => Boolean(n))
    : Object.values(state.nodes);

  // 4. Find collision-free sibling position anchored to targetNode
  const newPos = findSiblingPosition(targetNode, branchDir, existingNodes);

  // 5. Determine source and target handles
  const sourceHandle =
    parentEdge.sourceHandle ||
    (branchDir === 'left' ? 'left' : branchDir === 'top' ? 'top' : branchDir === 'bottom' ? 'bottom' : 'right');
  const targetHandle =
    parentEdge.targetHandle ||
    (branchDir === 'left' ? 'right' : branchDir === 'top' ? 'bottom' : branchDir === 'bottom' ? 'top' : 'left');

  const routingType = parentEdge.type || (parentEdge.data?.routingType as EdgeRoutingType) || 'smoothstep';
  const edgeColor = parentEdge.data?.color;
  const strokeWidth = parentEdge.data?.strokeWidth;

  // 6. Create connected sibling node
  const { nodeId: newSiblingId } = state.addConnectedNode(
    {
      type: 'shape',
      position: newPos,
      width: targetNode.width ?? 160,
      height: targetNode.height ?? 60,
      parentId: targetNode.parentId,
      extent: targetNode.extent,
      locked: false,
      data: {
        label,
        shapeType: targetNode.data.shapeType || 'rounded',
        locked: false,
        backgroundColor: targetNode.data.backgroundColor,
        borderColor: targetNode.data.borderColor,
        borderWidth: targetNode.data.borderWidth,
        color: targetNode.data.color,
      },
    },
    {
      source: parentNode.id,
      target: '',
      sourceHandle,
      targetHandle,
      type: routingType,
      data: {
        color: edgeColor,
        strokeWidth: strokeWidth,
      },
    }
  );

  // 7. Select newly created sibling node & update lastDirection
  state.setSelectedNodes([newSiblingId]);
  state.setLastDirection(branchDir);

  return newSiblingId;
}

/**
 * Spawns a connected neighbor node in the requested direction (`top` | `bottom` | `left` | `right`).
 */
export function spawnDirectionalNode(
  direction: PlacementDirection,
  sourceNodeId?: string
): string | null {
  const state = useProjectStore.getState();
  const targetId = sourceNodeId || state.selectedNodeIds[0];
  if (!targetId) return null;

  const targetNode = state.nodes[targetId];
  if (!targetNode) return null;

  // Record last spawn direction for OP-07
  state.setLastDirection(direction);

  const activePage = state.pages[state.activePageId];
  const existingNodes: NeuroNode[] = activePage
    ? activePage.nodeIds
        .map((id) => state.nodes[id])
        .filter((n): n is NeuroNode => Boolean(n))
    : Object.values(state.nodes);

  const newPos = findCollisionFreePosition(targetNode, direction, existingNodes);

  const handlePairs: Record<
    PlacementDirection,
    { sourceHandle: string; targetHandle: string; labelPrefix: string }
  > = {
    top: { sourceHandle: 'top', targetHandle: 'bottom', labelPrefix: 'Up' },
    bottom: { sourceHandle: 'bottom', targetHandle: 'top', labelPrefix: 'Down' },
    left: { sourceHandle: 'left', targetHandle: 'right', labelPrefix: 'Left' },
    right: { sourceHandle: 'right', targetHandle: 'left', labelPrefix: 'Right' },
  };

  const { sourceHandle, targetHandle, labelPrefix } = handlePairs[direction];

  const { nodeId: newId } = state.addConnectedNode(
    {
      type: 'shape',
      position: newPos,
      width: targetNode.width ?? 160,
      height: targetNode.height ?? 60,
      parentId: targetNode.parentId,
      extent: targetNode.extent,
      locked: false,
      data: {
        label: `${labelPrefix} Node`,
        shapeType: targetNode.data.shapeType || 'rounded',
        locked: false,
      },
    },
    {
      source: targetNode.id,
      target: '',
      sourceHandle,
      targetHandle,
    }
  );

  // Switch selection to the newly spawned directional node
  state.setSelectedNodes([newId]);

  return newId;
}

/**
 * OP-08: Directional Node Selection Navigation.
 * Moves selection focus to the closest node in the specified direction.
 */
export function navigateSelectionDirectionally(arrowKey: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'): string | null {
  const state = useProjectStore.getState();
  const currentId = state.selectedNodeIds[0];
  if (!currentId) return null;

  const currentNode = state.nodes[currentId];
  if (!currentNode) return null;

  const activePage = state.pages[state.activePageId];
  const candidateIds = activePage ? activePage.nodeIds : Object.keys(state.nodes);

  const cX = currentNode.position.x + (currentNode.width || 160) / 2;
  const cY = currentNode.position.y + (currentNode.height || 60) / 2;

  let bestNodeId: string | null = null;
  let bestDist = Infinity;

  for (const nid of candidateIds) {
    if (nid === currentId) continue;
    const node = state.nodes[nid];
    if (!node) continue;

    const nX = node.position.x + (node.width || 160) / 2;
    const nY = node.position.y + (node.height || 60) / 2;

    const dx = nX - cX;
    const dy = nY - cY;

    // Check angle / direction eligibility with strong primary axis dominance
    let isEligible = false;
    let score = Infinity;

    if (arrowKey === 'ArrowUp' && dy < -5) {
      if (Math.abs(dx) <= Math.abs(dy) * 1.2) {
        isEligible = true;
        score = Math.abs(dy) * 1.0 + Math.abs(dx) * 1.8;
      }
    } else if (arrowKey === 'ArrowDown' && dy > 5) {
      if (Math.abs(dx) <= Math.abs(dy) * 1.2) {
        isEligible = true;
        score = Math.abs(dy) * 1.0 + Math.abs(dx) * 1.8;
      }
    } else if (arrowKey === 'ArrowLeft' && dx < -5) {
      if (Math.abs(dy) <= Math.abs(dx) * 1.2) {
        isEligible = true;
        score = Math.abs(dx) * 1.0 + Math.abs(dy) * 1.8;
      }
    } else if (arrowKey === 'ArrowRight' && dx > 5) {
      if (Math.abs(dy) <= Math.abs(dx) * 1.2) {
        isEligible = true;
        score = Math.abs(dx) * 1.0 + Math.abs(dy) * 1.8;
      }
    }

    if (isEligible && score < bestDist) {
      bestDist = score;
      bestNodeId = nid;
    }
  }

  if (bestNodeId) {
    state.setSelectedNodes([bestNodeId]);
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(
        new CustomEvent('creative-neuro:ensure-node-visible', {
          detail: { nodeId: bestNodeId },
        })
      );
    }
    return bestNodeId;
  }
  return null;
}

/**
 * Nudges all unlocked selected nodes by 1px (or 10px when `shiftKey` is held).
 */
export function nudgeSelectedNodes(key: string, shiftKey = false): boolean {
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key)) {
    return false;
  }
  const state = useProjectStore.getState();
  if (state.selectedNodeIds.length === 0) return false;

  const step = shiftKey ? 10 : 1;
  const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
  const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
  const movableIds = state.selectedNodeIds.filter((id) => {
    const n = state.nodes[id];
    return n && !(n.locked || n.data?.locked);
  });
  if (movableIds.length > 0) {
    useProjectStore.setState((s) => {
      for (const id of movableIds) {
        const node = s.nodes[id];
        if (node) {
          node.position = {
            x: node.position.x + dx,
            y: node.position.y + dy,
          };
        }
      }
    });
  }
  return true;
}

/**
 * Global keydown event processor.
 * Exported for deterministic unit testing in node/happy-dom environments.
 */
export function handleGlobalKeyDown(e: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  target?: EventTarget | null;
  preventDefault?: () => void;
  isComposing?: boolean;
}): boolean {
  const state = useProjectStore.getState();
  const isMod = Boolean(e.metaKey || e.ctrlKey);

  if (e.key !== 'Enter') {
    lastMindMapFrameEnter = null;
  }

  // 1. Escape works globally to exit focused diagram mode, cancel inline editing, or reset tool mode
  if (e.key === 'Escape') {
    if (state.editingNodeId) {
      e.preventDefault?.();
      state.setEditingNodeId(null);
      return true;
    }
    if (state.focusedMindMapId) {
      if (
        typeof document !== 'undefined' &&
        document.querySelector('[data-testid="mindmap-focus-modal"]')
      ) {
        return false;
      }
      return false;
    }
    if (state.focusedDiagramId) {
      if (typeof document !== 'undefined' && document.querySelector('[data-testid="focus-diagram-modal"]')) {
        return false;
      }
      e.preventDefault?.();
      const focusedId = state.focusedDiagramId;
      state.setFocusedDiagramId(null);
      if (state.nodes[focusedId]) {
        state.updateNodeData(focusedId, {
          isFocused: false,
          diagramMode: 'embedded',
        });
      }
      return true;
    }
    if (state.focusedNestedDiagramTarget) {
      return false;
    }
    if (state.activeMindMapSelection?.editingItemId) {
      e.preventDefault?.();
      state.setActiveMindMapSelection({
        ...state.activeMindMapSelection,
        editingItemId: null,
        editingInitialValue: null,
      });
      return true;
    }
    if (
      !state.focusedMindMapId &&
      typeof document !== 'undefined' &&
      document.querySelector('[data-mindmap-transient="true"]')
    ) {
      e.preventDefault?.();
      window.dispatchEvent(new CustomEvent('creative-neuro:mindmap-dismiss-transient'));
      return true;
    }
    if (state.activeMindMapSelection) {
      e.preventDefault?.();
      state.setActiveMindMapSelection(null);
      return true;
    }
    if (state.activeDiagramSelection?.editingItemId) {
      e.preventDefault?.();
      state.setActiveDiagramSelection({
        ...state.activeDiagramSelection,
        editingItemId: null,
        editingInitialValue: null,
      });
      return true;
    }
    if (state.activeDiagramSelection) {
      e.preventDefault?.();
      state.setActiveDiagramSelection(null);
      return true;
    }
    if (state.connectorSourceNodeId) {
      e.preventDefault?.();
      useProjectStore.setState({ connectorSourceNodeId: null });
      return true;
    }
    if (state.toolMode !== 'select') {
      e.preventDefault?.();
      state.setToolMode('select');
      return true;
    }
    if (state.editingGroupId) {
      e.preventDefault?.();
      state.setEditingGroupId(null);
      return true;
    }
    if (state.selectedNodeIds.length > 0 || state.selectedEdgeIds.length > 0) {
      state.setSelectedNodes([]);
      state.setSelectedEdges([]);
      return true;
    }
  }

  // Guard: When FocusDiagramModal (or nested Diagram) is open, do not fire Page-level shortcuts behind the modal
  if (state.focusedDiagramId || state.focusedNestedDiagramTarget) {
    return false;
  }

  // Guard: Do not intercept keys when user is typing in an input, textarea, or CodeMirror editor
  if (isEditableTarget(e.target ?? null)) {
    return false;
  }

  // Guard: When inline text editing is active for a node, suppress all canvas-level hotkeys (e.g. Delete, Tab, navigation)
  if (state.editingNodeId) {
    return false;
  }

  // 2. Undo / Redo (`Cmd/Ctrl + Z`, `Cmd/Ctrl + Shift + Z`, `Cmd/Ctrl + Y`)
  if (isMod && !e.altKey) {
    const lowerKey = e.key.toLowerCase();
    if (lowerKey === 'z') {
      e.preventDefault?.();
      if (e.shiftKey) {
        state.redo();
      } else {
        state.undo();
      }
      return true;
    }
    if (lowerKey === 'y') {
      e.preventDefault?.();
      state.redo();
      return true;
    }
  }

  // Handle active MindMap inner shortcuts (Cmd+Arrow nudge, Tab, Enter, Space, Type-to-Edit, Arrow, Delete) before Page fallbacks (#64)
  const focusPath = state.focusedMindMapId
    ? state.focusedMindMapPath.length > 0
      ? state.focusedMindMapPath
      : [state.focusedMindMapId]
    : null;
  const selectionMatchesFocus =
    !focusPath ||
    (state.activeMindMapSelection !== null &&
      state.activeMindMapSelection.mindmapPath.length === focusPath.length &&
      state.activeMindMapSelection.mindmapPath.every((seg, i) => seg === focusPath[i]));

  const hasInnerMindMapSelection = Boolean(
    selectionMatchesFocus &&
      state.activeMindMapSelection &&
      (state.activeMindMapSelection.editingItemId ||
        state.activeMindMapSelection.nodeIds.length > 0 ||
        state.activeMindMapSelection.edgeIds.length > 0 ||
        state.activeMindMapSelection.summaryIds.length > 0 ||
        state.activeMindMapSelection.boundaryIds.length > 0)
  );
  if (hasInnerMindMapSelection) {
    return handleActiveMindMapKeyDown(e);
  }

  // Handle active Diagram inner shortcuts (Cmd+G, Cmd+Arrow nudge, F2/Space, Delete) before Page fallbacks (#83)
  if (
    state.activeDiagramSelection &&
    (state.activeDiagramSelection.editingItemId ||
      state.activeDiagramSelection.nodeIds.length > 0 ||
      state.activeDiagramSelection.edgeIds.length > 0)
  ) {
    const sel = state.activeDiagramSelection;
    const resolved = resolveDiagramByPath(state.nodes, sel.diagramPath);
    if (resolved && resolved.doc.mode !== 'reading') {
      if (isMod && !e.altKey) {
        const lowerKey = e.key.toLowerCase();
        if (lowerKey === 'g') {
          e.preventDefault?.();
          if (e.shiftKey) {
            if (sel.nodeIds.length > 0) {
              state.ungroupDiagramInnerNodes(sel.diagramPath, sel.nodeIds[0]);
            }
          } else if (sel.nodeIds.length > 0) {
            const selectedNodes = sel.nodeIds
              .map((id) => resolved.doc.nodes.find((n) => n.id === id))
              .filter((n): n is NeuroNode => Boolean(n));
            const firstGid = selectedNodes[0]?.groupId || selectedNodes[0]?.data?.groupId;
            const isAllSameGroup =
              Boolean(firstGid) &&
              selectedNodes.every((n) => (n.groupId || n.data?.groupId) === firstGid);
            if (isAllSameGroup && firstGid) {
              state.ungroupDiagramInnerNodes(sel.diagramPath, firstGid);
            } else if (sel.nodeIds.length > 1) {
              state.groupDiagramInnerNodes(sel.diagramPath, sel.nodeIds);
            }
          }
          return true;
        }
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
          if (sel.nodeIds.length > 0) {
            e.preventDefault?.();
            const step = e.shiftKey ? 10 : 1;
            const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
            const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
            state.nudgeDiagramInnerNodes(sel.diagramPath, sel.nodeIds, dx, dy);
            return true;
          }
        }
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && !isMod && !e.altKey) {
        e.preventDefault?.();
        state.deleteDiagramSelection(sel.diagramPath, {
          nodeIds: sel.nodeIds,
          edgeIds: sel.edgeIds,
        });
        return true;
      }

      if (
        (e.key === 'F2' || (e.key === 'Enter' && e.shiftKey)) &&
        !isMod &&
        !e.altKey &&
        sel.nodeIds.length === 1
      ) {
        const targetNode = resolved.doc.nodes.find((n) => n.id === sel.nodeIds[0]);
        if (
          targetNode &&
          targetNode.type !== 'diagram' &&
          targetNode.type !== 'mindmap' &&
          targetNode.type !== 'image' &&
          targetNode.type !== 'line'
        ) {
          e.preventDefault?.();
          state.setActiveDiagramSelection({
            ...sel,
            editingItemId: targetNode.id,
            editingInitialValue: null,
          });
          return true;
        }
      }
    }
  }

  // Guard: When MindMapFocusModal is open without an inner item selected, allow Focus tree fallback on Main root and block Page shortcuts underneath
  if (state.focusedMindMapId) {
    const mappedTool = !isMod && !e.altKey && !e.shiftKey ? resolveMindMapToolShortcut(e.key) : null;
    if (mappedTool) {
      const targetMmId =
        state.focusedMindMapPath.length > 0
          ? state.focusedMindMapPath[state.focusedMindMapPath.length - 1]
          : state.focusedMindMapId;
      e.preventDefault?.();
      dispatchMindMapTool(targetMmId, mappedTool);
      return true;
    }
    if (!isMod && !e.altKey && (e.key === 'Tab' || e.key === 'Enter' || ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key))) {
      const focusPath = state.focusedMindMapPath.length > 0 ? state.focusedMindMapPath : [state.focusedMindMapId];
      const resolved = resolveMindMapByPath(state.nodes, focusPath);
      const fallbackRootId = resolved
        ? resolved.doc.mainRootId || resolved.doc.nodes.find((n) => !n.hidden)?.id || null
        : null;
      if (resolved && fallbackRootId) {
        state.setActiveMindMapSelection({
          mindmapPath: focusPath,
          nodeIds: [fallbackRootId],
          edgeIds: [],
          summaryIds: [],
          boundaryIds: [],
          editingItemId: null,
          editingInitialValue: null,
        });
        if (e.key === 'Tab' || e.key === 'Enter') {
          return handleActiveMindMapKeyDown(e);
        }
        e.preventDefault?.();
        return true;
      }
    }
    return false;
  }

  if (isMod && !e.altKey) {
    const lowerKey = e.key.toLowerCase();
    if (lowerKey === 'g') {
      e.preventDefault?.();
      if (e.shiftKey) {
        if (state.selectedNodeIds.length > 0) {
          state.ungroupNodes(state.selectedNodeIds[0]);
        }
      } else if (state.selectedNodeIds.length > 0) {
        const selectedNodes = state.selectedNodeIds
          .map((id) => state.nodes[id])
          .filter(Boolean);
        const firstGid = selectedNodes[0]?.groupId || selectedNodes[0]?.data?.groupId;
        const isAllSameGroup =
          Boolean(firstGid) &&
          selectedNodes.every((n) => (n.groupId || n.data?.groupId) === firstGid);
        if (isAllSameGroup && firstGid) {
          state.ungroupNodes(firstGid);
        } else if (state.selectedNodeIds.length > 1) {
          state.groupSelectedNodes();
        }
      }
      return true;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      if (state.selectedNodeIds.length > 0) {
        e.preventDefault?.();
        return nudgeSelectedNodes(e.key, Boolean(e.shiftKey));
      }
    }
  }

  // 3. Alt / Option + Arrow Keys -> Directional Connected Node Creation
  if (e.altKey && !isMod) {
    if (e.key === 'ArrowUp') {
      e.preventDefault?.();
      spawnDirectionalNode('top');
      return true;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault?.();
      spawnDirectionalNode('bottom');
      return true;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault?.();
      spawnDirectionalNode('left');
      return true;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault?.();
      spawnDirectionalNode('right');
      return true;
    }
  }

  // 3.5 OP-08: Directional Selection Jump with Plain Arrow Keys (when a node is selected)
  if (!isMod && !e.altKey && !e.shiftKey) {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      if (state.selectedNodeIds.length > 0) {
        e.preventDefault?.();
        navigateSelectionDirectionally(e.key as 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight');
        return true;
      }
    }
  }

  // 4. Tab -> Create Child Node to the Right (per README.md)
  if (e.key === 'Tab' && !isMod && !e.altKey && !e.shiftKey) {
    if (state.selectedNodeIds.length > 0) {
      if (
        state.selectedNodeIds.length === 1 &&
        state.nodes[state.selectedNodeIds[0]]?.type === 'mindmap'
      ) {
        return false;
      }
      e.preventDefault?.();
      spawnChildNode();
      return true;
    }
  }

  // 5. Enter -> Double-Enter opens MindMap Focus Editing; Sibling Node for Shape / Inline Edit for Text & Frame
  if (e.key === 'Enter' && !isMod && !e.altKey && !e.shiftKey) {
    if (state.selectedNodeIds.length === 1) {
      const singleNode = state.nodes[state.selectedNodeIds[0]];
      if (singleNode?.type === 'mindmap') {
        e.preventDefault?.();
        const now = Date.now();
        if (
          lastMindMapFrameEnter &&
          lastMindMapFrameEnter.nodeId === singleNode.id &&
          now - lastMindMapFrameEnter.timestamp <= 600
        ) {
          lastMindMapFrameEnter = null;
          state.setFocusedMindMapId(singleNode.id, [singleNode.id]);
          return true;
        }
        lastMindMapFrameEnter = { nodeId: singleNode.id, timestamp: now };
        return true;
      }
      if (singleNode?.type === 'text' || singleNode?.type === 'frame') {
        e.preventDefault?.();
        state.setEditingNodeId(singleNode.id, null);
        return true;
      }
      e.preventDefault?.();
      spawnSiblingNode();
      return true;
    } else if (state.selectedNodeIds.length > 1) {
      e.preventDefault?.();
      spawnSiblingNode();
      return true;
    }
  }

  // 5.5 F2 or Shift+Enter -> Explicitly Activate Inline Editing (shape/text/frame only)
  if ((e.key === 'F2' || (e.key === 'Enter' && e.shiftKey)) && !isMod && !e.altKey) {
    if (state.selectedNodeIds.length === 1) {
      const targetNode = state.nodes[state.selectedNodeIds[0]];
      if (
        targetNode &&
        targetNode.type !== 'diagram' &&
        targetNode.type !== 'mindmap' &&
        targetNode.type !== 'image' &&
        targetNode.type !== 'line'
      ) {
        e.preventDefault?.();
        state.setEditingNodeId(targetNode.id, null);
        return true;
      }
    }
  }

  // 6. Delete / Backspace -> Delete Selected Nodes & Edges
  if ((e.key === 'Delete' || e.key === 'Backspace') && !isMod && !e.altKey) {
    if (state.selectedNodeIds.length > 0 || state.selectedEdgeIds.length > 0) {
      e.preventDefault?.();
      state.batchDelete([...state.selectedNodeIds], [...state.selectedEdgeIds]);
      return true;
    }
  }

  // 6.5 Direct Type-to-Edit: Typing on a single selected node enters inline edit mode
  if (!isMod && !e.altKey && state.selectedNodeIds.length === 1) {
    const targetNodeId = state.selectedNodeIds[0];
    const targetNode = state.nodes[targetNodeId];

    // Only shape, text, and frame nodes support Page-level inline text editing (exclude diagram, mindmap, image, and line)
    if (
      targetNode &&
      targetNode.type !== 'diagram' &&
      targetNode.type !== 'mindmap' &&
      targetNode.type !== 'image' &&
      targetNode.type !== 'line'
    ) {
      // Space key: Append from the last character of existing text
      if (e.key === ' ') {
        e.preventDefault?.();
        state.setEditingNodeId(targetNodeId, ' ');
        return true;
      }

      // Chinese / IME composition or Process key (keyCode 229, Process, isComposing, or non-ASCII)
      const isIme =
        e.key === 'Process' ||
        Boolean(e.isComposing) ||
        (e as KeyboardEvent).keyCode === 229 ||
        /[^\x00-\x7F]/.test(e.key);

      if (isIme) {
        // DO NOT directly receive or display that key as committed text.
        // Enter inline edit mode with clean replacement state so the OS IME stays in composition state
        // and never loses the first character.
        state.setEditingNodeId(targetNodeId, '');
        return true;
      }

      // Printable single character (English letters, numbers, symbols): Directly replace content
      if (e.key.length === 1) {
        e.preventDefault?.();
        state.setEditingNodeId(targetNodeId, e.key);
        return true;
      }
    }
  }

  // 7. Single-Key Tool Mode Shortcuts (V, R, T, C, P, F, D)
  if (!isMod && !e.altKey && !e.shiftKey) {
    // When inside an editing MindMap with NO inner nodes selected (or only outer MindMap selected), V/R/T/C/I/D/M switches the MindMap's inner tool
    const mappedMindMapTool = resolveMindMapToolShortcut(e.key);
    if (mappedMindMapTool) {
      const innerSel = state.activeMindMapSelection;
      const focusedMmId = state.focusedMindMapId;
      const singleOuterMmId =
        state.selectedNodeIds.length === 1 &&
        state.nodes[state.selectedNodeIds[0]]?.type === 'mindmap' &&
        state.nodes[state.selectedNodeIds[0]]?.data.mindmap?.mode === 'editing'
          ? state.selectedNodeIds[0]
          : null;
      const innerSelTargetId =
        innerSel &&
        innerSel.nodeIds.length === 0 &&
        resolveMindMapByPath(state.nodes, innerSel.mindmapPath)?.doc.mode === 'editing'
          ? innerSel.mindmapPath[innerSel.mindmapPath.length - 1]
          : null;
      const noInnerNodesSelected = !innerSel || innerSel.nodeIds.length === 0;
      const targetMmId = focusedMmId || innerSelTargetId || singleOuterMmId;
      if (targetMmId && noInnerNodesSelected) {
        e.preventDefault?.();
        dispatchMindMapTool(targetMmId, mappedMindMapTool);
        return true;
      }
    }

    const keyMap: Record<string, ToolMode> = {
      v: 'select',
      r: 'shape',
      l: 'line',
      t: 'text',
      c: 'connect',
      p: 'draw',
      f: 'frame',
      d: 'diagram',
      m: 'mindmap',
      i: 'image',
    };
    const mappedMode = keyMap[e.key.toLowerCase()];
    if (mappedMode) {
      e.preventDefault?.();
      if (mappedMode === 'connect' && state.toolMode === 'connect') {
        const cycleOrder: EdgeRoutingType[] = ['smoothstep', 'straight', 'bezier'];
        const labelMap: Record<EdgeRoutingType, string> = {
          smoothstep: 'Step',
          straight: 'Line',
          bezier: 'Curve',
        };
        const current = state.defaultEdgeRoutingType || 'smoothstep';
        const idx = cycleOrder.indexOf(current);
        const nextRouting = cycleOrder[(idx + 1) % cycleOrder.length];
        state.setDefaultEdgeRoutingType(nextRouting);
        state.setToolFeedback({
          message: `Connector: ${labelMap[nextRouting]}`,
          routingType: nextRouting,
          timestamp: Date.now(),
          ...(lastPointerPos ? { x: lastPointerPos.x, y: lastPointerPos.y } : {}),
        });
      } else {
        state.setToolMode(mappedMode);
      }
      return true;
    }
  }

  return false;
}

export const ShortcutsHandler: React.FC = () => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      handleGlobalKeyDown(e);
    };

    const handleCompositionStart = () => {
      const state = useProjectStore.getState();
      const innerSel = state.activeMindMapSelection;
      if (innerSel && innerSel.nodeIds.length === 1 && !innerSel.editingItemId) {
        const resolved = resolveMindMapByPath(state.nodes, innerSel.mindmapPath);
        const innerNode = resolved?.doc.nodes.find((n) => n.id === innerSel.nodeIds[0]);
        if (
          resolved &&
          resolved.doc.mode !== 'reading' &&
          innerNode &&
          innerNode.type !== 'diagram' &&
          innerNode.type !== 'mindmap' &&
          innerNode.type !== 'image'
        ) {
          state.setActiveMindMapSelection({
            ...innerSel,
            editingItemId: innerNode.id,
            editingInitialValue: '',
          });
          return;
        }
      }
      if (state.selectedNodeIds.length === 1) {
        const targetNode = state.nodes[state.selectedNodeIds[0]];
        if (
          targetNode &&
          targetNode.type !== 'diagram' &&
          targetNode.type !== 'mindmap' &&
          targetNode.type !== 'image'
        ) {
          state.setEditingNodeId(targetNode.id, '');
        }
      }
    };

    const handlePointerMove = (e: PointerEvent | MouseEvent) => {
      lastPointerPos = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('mousemove', handlePointerMove, { passive: true });
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('compositionstart', handleCompositionStart);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('mousemove', handlePointerMove);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('compositionstart', handleCompositionStart);
    };
  }, []);

  return null;
};

export default ShortcutsHandler;
