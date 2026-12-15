/**
 * Canvas Tools - looking up objects on the current Page by id
 * Path: src/canvasTools/pageObjects.ts
 */
import type { NeuroNode } from '../types/index.ts';
import type { ProjectState } from '../store/useProjectStore.ts';
import { CanvasToolError } from './types.ts';
import { assertUnlocked, type LockAction } from './lock.ts';

/** The object `id` on the current Page; rejects the call when there is none. */
export function requirePageObject(state: ProjectState, id: string): NeuroNode {
  const page = state.pages[state.activePageId];
  const node = state.nodes[id];
  if (!node || !page?.nodeIds.includes(id)) {
    throw new CanvasToolError(`no object with id "${id}" on the current Page`);
  }
  return node;
}

/** `requirePageObject` plus the shared Lock check (the object itself and every Frame containing it). */
export function requireUnlockedPageObject(state: ProjectState, id: string, action: LockAction): NeuroNode {
  const node = requirePageObject(state, id);
  assertUnlocked(action, { nodes: state.nodes, id });
  return node;
}
