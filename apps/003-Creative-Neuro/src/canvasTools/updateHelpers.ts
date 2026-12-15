/**
 * Canvas Tools - helpers shared by the tools that change an existing object
 * (update_object, move_objects, update_diagram_node, update_diagram_frame, create_diagram_frame)
 * Path: src/canvasTools/updateHelpers.ts
 */
import type { NeuroNode } from '../types/index.ts';
import { resolveAbsoluteNodePos } from '../utils/frameContainment.ts';
import { CanvasToolError } from './types.ts';
import type { LockAction } from './lock.ts';

/** Arguments that only say which object is meant. */
const TARGET_KEYS = new Set(['id', 'diagramId']);
const POSITION_KEYS = new Set(['x', 'y', 'dx', 'dy']);

/**
 * The Lock action a change amounts to: 'move' when the given arguments only move the object
 * (so the reason reads "cannot move it"), otherwise 'change'.
 */
export function lockActionFor(args: object): LockAction {
  const keys = Object.keys(args).filter((key) => !TARGET_KEYS.has(key));
  return keys.every((key) => POSITION_KEYS.has(key)) ? 'move' : 'change';
}

/** Rejects a width / height that is not greater than 0; `subject` names the object in the message. */
export function assertPositiveSize(size: { width?: number; height?: number }, subject?: string): void {
  for (const key of ['width', 'height'] as const) {
    const value = size[key];
    if (value !== undefined && value <= 0) {
      throw new CanvasToolError(`"${key}"${subject ? ` of "${subject}"` : ''} must be greater than 0`);
    }
  }
}

/**
 * The offset that puts `node` at x / y in its scope's coordinates (the Page, or a Diagram's own),
 * although a node inside a Frame stores its position relative to the Frame. Omitted: no offset.
 */
export function offsetTo(node: NeuroNode, nodesById: Record<string, NeuroNode>, x?: number, y?: number) {
  const absolute = resolveAbsoluteNodePos(node, nodesById);
  return { dx: x === undefined ? 0 : x - absolute.x, dy: y === undefined ? 0 : y - absolute.y };
}

/** The stored position (relative to its Frame, if any) that puts `node` at x / y (see `offsetTo`). */
export function storedPosition(node: NeuroNode, nodesById: Record<string, NeuroNode>, x?: number, y?: number) {
  const { dx, dy } = offsetTo(node, nodesById, x, y);
  return { x: node.position.x + dx, y: node.position.y + dy };
}
