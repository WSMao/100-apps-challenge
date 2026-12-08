/**
 * Creative-Neuro Diagram Focus navigation (Enter x2 in, Esc x2 out, path based)
 * Path: src/components/diagram/diagramFocusNavigation.ts
 *
 * Diagram Focus follows the MindMap rule (`engine/interaction/focusDoublePress`): entering needs
 * two `Enter` presses and leaving needs two `Esc` presses inside the same time window. Focus is
 * addressed by a path, so a Diagram inside a Diagram can be focused and `Esc` x2 climbs exactly one
 * level. An `Esc` that cancels another state (connect / tool mode, group edit, inline editing)
 * is consumed by that state and does not count toward the two presses.
 */

import {
  handleFocusMindMapKeyDown,
  isWithinDoublePressWindow,
  resolveFocusedDiagramPath,
} from '../../engine/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';

type StoreState = ReturnType<typeof useProjectStore.getState>;

let lastCountedEscTime: number | null = null;
let lastFocusEnter: { key: string; time: number } | null = null;

export function resetDiagramFocusEscape(): void {
  lastCountedEscTime = null;
  lastFocusEnter = null;
}

/**
 * Registers an `Enter` on the Diagram identified by `path`. Returns true on the second press
 * inside the window, i.e. when the Diagram should enter Focus.
 */
export function registerDiagramFocusEnter(path: string[], now: number = Date.now()): boolean {
  const key = path.join('::');
  if (lastFocusEnter && lastFocusEnter.key === key && isWithinDoublePressWindow(lastFocusEnter.time, now)) {
    lastFocusEnter = null;
    return true;
  }
  lastFocusEnter = { key, time: now };
  return false;
}

/** Any non-Enter key breaks an Enter sequence (same as the MindMap Enter rule). */
export function breakDiagramFocusEnterSequence(): void {
  lastFocusEnter = null;
}

/** Whether an Esc right now would have to cancel something other than leaving Focus. */
export function hasDiagramFocusTransientState(state: StoreState): boolean {
  const sel = state.activeDiagramSelection;
  return Boolean(
    state.editingNodeId ||
      sel?.editingItemId ||
      sel?.editingEdgeId ||
      sel?.editingGroupId ||
      state.connectorSourceNodeId ||
      state.toolMode !== 'select'
  );
}

/** Cancels the highest-priority transient state (editing, group edit, connect, tool mode). */
function cancelDiagramFocusTransientState(state: StoreState): void {
  const sel = state.activeDiagramSelection;
  if (state.editingNodeId) {
    state.setEditingNodeId(null);
  } else if (sel?.editingItemId || sel?.editingEdgeId) {
    state.setActiveDiagramSelection({
      ...sel,
      editingItemId: null,
      editingInitialValue: null,
      editingEdgeId: null,
    });
  } else if (sel?.editingGroupId) {
    state.setActiveDiagramSelection({ ...sel, editingGroupId: null });
  } else if (state.connectorSourceNodeId) {
    useProjectStore.setState({ connectorSourceNodeId: null });
  } else if (state.toolMode !== 'select') {
    state.setToolMode('select');
  }
}

export type DiagramFocusEscapeResult = 'none' | 'cancelled' | 'armed' | 'exited-level' | 'exited';

/**
 * `Esc` pressed while a Diagram is in Focus. Returns what happened so callers can decide whether
 * the key was consumed (everything except `'none'`).
 */
export function pressEscapeInDiagramFocus(now: number = Date.now()): DiagramFocusEscapeResult {
  const state = useProjectStore.getState();
  const path = resolveFocusedDiagramPath(state);
  if (!path) return 'none';

  const res = handleFocusMindMapKeyDown({
    key: 'Escape',
    now,
    lastEscTime: lastCountedEscTime,
    hasTransientState: hasDiagramFocusTransientState(state),
  });
  lastCountedEscTime = res.nextLastEscTime;

  if (res.clearTransient) {
    cancelDiagramFocusTransientState(state);
    return 'cancelled';
  }
  if (!res.shouldClose) return 'armed';

  if (path.length > 1) {
    state.setFocusedDiagramPath(path.slice(0, -1));
    return 'exited-level';
  }
  const focusedId = path[0];
  state.setFocusedDiagramId(null);
  if (state.nodes[focusedId]) {
    state.updateNodeData(focusedId, { isFocused: false, diagramMode: 'embedded' });
  }
  return 'exited';
}
