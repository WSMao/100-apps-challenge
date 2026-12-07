/**
 * Creative-Neuro Shared Interaction Layer: Focus double-press (Enter x2 / Esc x2)
 * Path: src/engine/interaction/focusDoublePress.ts
 *
 * The MindMap Focus entry / exit rule, shared as-is by Diagram Focus: a press only counts when the
 * previous counted press happened within `FOCUS_DOUBLE_PRESS_WINDOW_MS`. An Esc that has to cancel
 * another (transient) state is consumed by that state and does not count.
 */

export const FOCUS_DOUBLE_PRESS_WINDOW_MS = 600;

export interface FocusMindMapKeyInput {
  key: string;
  now: number;
  lastEscTime: number | null;
  hasTransientState: boolean;
}

export interface FocusMindMapKeyResult {
  shouldClose: boolean;
  nextLastEscTime: number | null;
  clearTransient?: boolean;
}

export function handleFocusMindMapKeyDown(
  input: FocusMindMapKeyInput
): FocusMindMapKeyResult {
  if (input.key !== 'Escape') {
    return {
      shouldClose: false,
      nextLastEscTime: null,
    };
  }
  if (input.hasTransientState) {
    return {
      shouldClose: false,
      nextLastEscTime: null,
      clearTransient: true,
    };
  }
  if (input.lastEscTime !== null && input.now - input.lastEscTime <= FOCUS_DOUBLE_PRESS_WINDOW_MS) {
    return {
      shouldClose: true,
      nextLastEscTime: null,
    };
  }
  return {
    shouldClose: false,
    nextLastEscTime: input.now,
  };
}

/** True when `now` falls inside the double-press window that started at `previous`. */
export function isWithinDoublePressWindow(previous: number | null, now: number): boolean {
  return previous !== null && now - previous <= FOCUS_DOUBLE_PRESS_WINDOW_MS;
}
