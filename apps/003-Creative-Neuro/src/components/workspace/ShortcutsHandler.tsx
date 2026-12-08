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
 * - `Cmd/Ctrl + C / X / V / D`: Copy / Cut / Paste / Duplicate nodes (#99, see nodeClipboardController.ts)
 * - `Delete` / `Backspace`: Delete selected nodes and edges (when not typing in inputs/CodeMirror)
 * - `Escape`: Exit focused diagram mode (`setFocusedDiagramId(null)`) or reset tool mode to `select`
 * - `V`, `R`, `T`, `C`, `P`, `F`, `D`: Quick tool mode switching
 */

import React, { useEffect } from 'react';
import type { NeuroNode, NeuroEdge, ToolMode, EdgeRoutingType } from '../../types/index.ts';

let lastPointerPos: { x: number; y: number } | null = null;
import { useProjectStore } from '../../store/projectStore.ts';
import {
  findDirectionalNeighbor,
  navigateMindMapSelection,
  planChildSpawn,
  planDirectionalSpawn,
  planSiblingSpawn,
  resolveDiagramByPath,
  resolveInteractionKey,
  resolveMindMapByPath,
  PAGE_INTERACTION_POLICY,
  type InteractionCommand,
  type InteractionScope,
  type PlacementDirection,
  type SpawnContext,
  type SpawnPlan,
} from '../../engine/index.ts';
import {
  handleDiagramScopeKeyDown,
  resolveActiveDiagramScopePath,
} from './diagramInteractionScope.ts';
import { handleClipboardKey, recordPointerPosition } from './nodeClipboardController.ts';
import {
  breakDiagramFocusEnterSequence,
  pressEscapeInDiagramFocus,
  registerDiagramFocusEnter,
} from '../diagram/diagramFocusNavigation.ts';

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
 * Node copy / paste entry of the global key handler (#99), the one place that calls `handleClipboardKey`. It is
 * also reached from the guards that keep Page-level shortcuts suppressed behind the legacy Diagram Focus modal,
 * whose objects can still be copied / cut / pasted / duplicated. Never while typing.
 */
function handleClipboardShortcut(
  state: ReturnType<typeof useProjectStore.getState>,
  e: Parameters<typeof handleClipboardKey>[1] & { target?: EventTarget | null }
): boolean {
  if (isEditableTarget(e.target ?? null)) return false;
  return handleClipboardKey(state, e);
}

function buildPageSpawnContext(): SpawnContext {
  const state = useProjectStore.getState();
  const activePage = state.pages[state.activePageId];
  const nodes: NeuroNode[] = activePage
    ? activePage.nodeIds.map((id) => state.nodes[id]).filter((n): n is NeuroNode => Boolean(n))
    : Object.values(state.nodes);
  const edges: NeuroEdge[] = activePage
    ? activePage.edgeIds.map((id) => state.edges[id]).filter((e): e is NeuroEdge => Boolean(e))
    : Object.values(state.edges);
  return {
    nodes,
    edges,
    lastDirection: state.lastDirection || 'right',
    defaultRouting: (state.defaultEdgeRoutingType || 'smoothstep') as EdgeRoutingType,
  };
}

/** Executes a shared spawn plan on the Page (single atomic node + Connector creation). */
function executePageSpawnPlan(plan: SpawnPlan): string {
  const state = useProjectStore.getState();
  const { nodeId } = state.addConnectedNode(plan.node, plan.edge);
  state.setSelectedNodes([nodeId]);
  if (plan.nextLastDirection) state.setLastDirection(plan.nextLastDirection);
  return nodeId;
}

/**
 * Spawns a child node from the target/selected node in `lastDirection` (defaulting to 'right').
 * Plan geometry is shared with the Diagram scope (`planChildSpawn`).
 */
export function spawnChildNode(sourceNodeId?: string, label: string = 'Child Node'): string | null {
  const state = useProjectStore.getState();
  const targetNode = state.nodes[sourceNodeId || state.selectedNodeIds[0]];
  if (!targetNode) return null;
  return executePageSpawnPlan(planChildSpawn(targetNode, buildPageSpawnContext(), label));
}

/**
 * Spawns a sibling node (shares the parent Connector); a root node spawns a Main Topic child.
 */
export function spawnSiblingNode(sourceNodeId?: string, label: string = 'Sibling Node'): string | null {
  const state = useProjectStore.getState();
  const targetNode = state.nodes[sourceNodeId || state.selectedNodeIds[0]];
  if (!targetNode) return null;
  return executePageSpawnPlan(planSiblingSpawn(targetNode, buildPageSpawnContext(), label));
}

/**
 * Spawns a connected neighbor node in the requested direction (`top` | `bottom` | `left` | `right`).
 */
export function spawnDirectionalNode(
  direction: PlacementDirection,
  sourceNodeId?: string
): string | null {
  const state = useProjectStore.getState();
  const targetNode = state.nodes[sourceNodeId || state.selectedNodeIds[0]];
  if (!targetNode) return null;
  state.setLastDirection(direction);
  return executePageSpawnPlan(planDirectionalSpawn(targetNode, direction, buildPageSpawnContext()));
}

/**
 * OP-08: Directional Node Selection Navigation.
 * Moves selection focus to the closest node in the specified direction.
 */
export function navigateSelectionDirectionally(arrowKey: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'): string | null {
  const state = useProjectStore.getState();
  const currentId = state.selectedNodeIds[0];
  if (!currentId || !state.nodes[currentId]) return null;

  const activePage = state.pages[state.activePageId];
  const candidates = (activePage ? activePage.nodeIds : Object.keys(state.nodes))
    .map((id) => state.nodes[id])
    .filter((n): n is NeuroNode => Boolean(n));

  const bestNodeId = findDirectionalNeighbor(candidates, currentId, arrowKey);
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
    breakDiagramFocusEnterSequence();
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
      // Esc x2 leaves Focus (one level for a nested Diagram); an Esc that cancels another state
      // (connect mode, group edit, inline editing) does not count.
      pressEscapeInDiagramFocus();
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
    if (state.activeDiagramSelection?.editingGroupId) {
      // Leave in-group editing first; the selection stays (Page parity)
      e.preventDefault?.();
      state.setActiveDiagramSelection({ ...state.activeDiagramSelection, editingGroupId: null });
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

  // Guard: nested MindMap Focus targets keep Page-level shortcuts suppressed (node copy / paste still works there)
  if (state.focusedNestedDiagramTarget) {
    return handleClipboardShortcut(state, e);
  }

  // The Diagram scope (inner selection in Editing, or Focus Mode) owns keyboard input
  // so that no key can ever create or change a Page object while working inside a Diagram.
  const diagramScopePath = resolveActiveDiagramScopePath(state);

  // Guard: legacy (non-document) focused Diagram: do not fire Page-level shortcuts behind it
  if (state.focusedDiagramId && !diagramScopePath) {
    return handleClipboardShortcut(state, e);
  }

  // Guard: Do not intercept keys when user is typing in an input, textarea, or CodeMirror editor
  if (isEditableTarget(e.target ?? null)) {
    return false;
  }

  // Guard: When inline text editing is active for a node, suppress all canvas-level hotkeys (e.g. Delete, Tab, navigation)
  if (state.editingNodeId) {
    return false;
  }

  // Guard: Inline editing of an inner Diagram object / Connector label owns the keyboard.
  // Only a selection that still points at an existing Diagram can own it; a stale one (the
  // Diagram was deleted / replaced) must never block the Page keyboard.
  if (
    (state.activeDiagramSelection?.editingItemId || state.activeDiagramSelection?.editingEdgeId) &&
    resolveDiagramByPath(state.nodes, state.activeDiagramSelection.diagramPath)
  ) {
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

  // Node copy / paste (#99): ⌘C / ⌘X / ⌘V / ⌘D in the scope that owns the keyboard (Page, Diagram, MindMap).
  // Reached only after the text-editing guards above, so typing in inputs / CodeMirror is never intercepted.
  if (handleClipboardShortcut(state, e)) return true;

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

  // Shared interaction layer, Diagram scope (Editing inner selection or Focus Mode) (#83, #89)
  if (diagramScopePath && !state.focusedMindMapId) {
    return handleDiagramScopeKeyDown(state, diagramScopePath, e);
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

  // Shared interaction layer, Page scope (reference behavior)
  const pageScope: InteractionScope = {
    kind: 'page',
    path: [],
    nodes: Object.values(state.nodes),
    edges: Object.values(state.edges),
    selectedNodeIds: state.selectedNodeIds,
    selectedEdgeIds: state.selectedEdgeIds,
    toolMode: state.toolMode,
    editable: true,
  };
  const cmd = resolveInteractionKey(pageScope, PAGE_INTERACTION_POLICY, e);
  if (!cmd) return false;

  // When inside an editing MindMap with NO inner nodes selected (or only the outer MindMap selected),
  // V/R/T/C/I/D/M switches the MindMap's inner tool instead of the Page tool.
  if (cmd.type === 'set-tool' || cmd.type === 'cycle-connector') {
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
  }

  return executePageCommand(state, cmd, e);
}

function executePageCommand(
  state: ReturnType<typeof useProjectStore.getState>,
  cmd: InteractionCommand,
  e: Parameters<typeof handleGlobalKeyDown>[0]
): boolean {
  switch (cmd.type) {
    case 'consume':
      e.preventDefault?.();
      return true;
    case 'nudge':
      e.preventDefault?.();
      return nudgeSelectedNodes(e.key, Boolean(e.shiftKey));
    case 'group':
      e.preventDefault?.();
      state.groupSelectedNodes();
      return true;
    case 'ungroup':
      e.preventDefault?.();
      state.ungroupNodes(cmd.targetId);
      return true;
    case 'spawn-directional':
      e.preventDefault?.();
      spawnDirectionalNode(cmd.direction);
      return true;
    case 'navigate':
      e.preventDefault?.();
      navigateSelectionDirectionally(cmd.key);
      return true;
    case 'spawn-child':
      e.preventDefault?.();
      spawnChildNode();
      return true;
    case 'spawn-sibling':
      e.preventDefault?.();
      spawnSiblingNode();
      return true;
    case 'edit':
      // IME composition keeps the native key event so the OS IME never loses the first character
      if (cmd.initial !== '') e.preventDefault?.();
      state.setEditingNodeId(cmd.nodeId, cmd.initial);
      return true;
    case 'enter-focus':
      e.preventDefault?.();
      // Same double-press rule as MindMap: Enter x2 enters Focus
      if (registerDiagramFocusEnter([cmd.nodeId])) {
        state.setFocusedDiagramId(cmd.nodeId);
      }
      return true;
    case 'mindmap-enter': {
      e.preventDefault?.();
      const now = Date.now();
      if (
        lastMindMapFrameEnter &&
        lastMindMapFrameEnter.nodeId === cmd.nodeId &&
        now - lastMindMapFrameEnter.timestamp <= 600
      ) {
        lastMindMapFrameEnter = null;
        state.setFocusedMindMapId(cmd.nodeId, [cmd.nodeId]);
        return true;
      }
      lastMindMapFrameEnter = { nodeId: cmd.nodeId, timestamp: now };
      return true;
    }
    case 'delete':
      e.preventDefault?.();
      state.batchDelete([...state.selectedNodeIds], [...state.selectedEdgeIds]);
      return true;
    case 'set-tool':
      e.preventDefault?.();
      state.setToolMode(cmd.tool);
      return true;
    case 'cycle-connector': {
      e.preventDefault?.();
      const cycleOrder: EdgeRoutingType[] = ['smoothstep', 'straight', 'bezier'];
      const labelMap: Record<EdgeRoutingType, string> = {
        smoothstep: 'Step',
        straight: 'Line',
        bezier: 'Curve',
      };
      const current = state.defaultEdgeRoutingType || 'smoothstep';
      const nextRouting = cycleOrder[(cycleOrder.indexOf(current) + 1) % cycleOrder.length];
      state.setDefaultEdgeRoutingType(nextRouting);
      state.setToolFeedback({
        message: `Connector: ${labelMap[nextRouting]}`,
        routingType: nextRouting,
        timestamp: Date.now(),
        ...(lastPointerPos ? { x: lastPointerPos.x, y: lastPointerPos.y } : {}),
      });
      return true;
    }
    default:
      return false;
  }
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
      recordPointerPosition(e.clientX, e.clientY);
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
