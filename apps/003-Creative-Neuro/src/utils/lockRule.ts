/**
 * The Lock rule (ADR-0001, GLOSSARY "Lock") shared by the store and the Canvas Tools
 * Path: src/utils/lockRule.ts
 *
 * An object is locked when its `locked` flag or `data.locked` is set. Whether a Frame containing it
 * is locked is checked by the callers that need it (see src/canvasTools/lock.ts).
 */

/** The fields the Lock rule reads; Page nodes and Diagram / MindMap inner nodes both have them. */
export interface LockableNode {
  id: string;
  type?: string;
  parentId?: string;
  locked?: boolean;
  data?: { locked?: boolean; label?: string; title?: string };
}

export const isLocked = (node: Pick<LockableNode, 'locked' | 'data'>): boolean => Boolean(node.locked || node.data?.locked);
