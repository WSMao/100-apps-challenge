/**
 * Temporary nodes: store nodes that belong to no Page and are never saved (#310, spec #253).
 * Path: src/utils/temporaryNodes.ts
 *
 * The editable conversion preview keeps the converted Diagram / MindMap in `state.nodes` so the real focus editors
 * can edit it. Every place that persists or shares the project (autosave, export, cross-tab sync, duplicate) goes
 * through the helpers here and ignores such nodes; a leftover from a closed tab is dropped on the next load.
 * Pure: no store access.
 */
import type { NeuroNode } from '../types/index.ts';

/** Id prefix of a temporary node. */
export const TEMPORARY_NODE_PREFIX = 'convert-preview-';

export const isTemporaryNodeId = (id: string): boolean => id.startsWith(TEMPORARY_NODE_PREFIX);

/** `nodes` without the temporary ones; the same object when there are none (so equality checks stay cheap). */
export function withoutTemporaryNodes<T extends Record<string, NeuroNode>>(nodes: T): T {
  let found = false;
  for (const id in nodes) {
    if (isTemporaryNodeId(id)) {
      found = true;
      break;
    }
  }
  if (!found) return nodes;
  return Object.fromEntries(Object.entries(nodes).filter(([id]) => !isTemporaryNodeId(id))) as T;
}

/** Whether `a` and `b` hold the very same nodes once temporary ones are left out (references compared). */
export function sameNodesIgnoringTemporary(a: Record<string, NeuroNode>, b: Record<string, NeuroNode>): boolean {
  if (a === b) return true;
  let count = 0;
  for (const id in a) {
    if (isTemporaryNodeId(id)) continue;
    if (a[id] !== b[id]) return false;
    count++;
  }
  for (const id in b) {
    if (isTemporaryNodeId(id)) continue;
    count--;
  }
  return count === 0;
}
