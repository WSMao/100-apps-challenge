/**
 * Canvas Tools - the shared Lock check (ADR-0001, GLOSSARY "Lock")
 * Path: src/canvasTools/lock.ts
 *
 * Every tool that changes, moves, deletes or lays out an existing object calls `assertUnlocked`
 * before touching the store. An object counts as locked when it is locked itself or when any Frame
 * containing it (the `parentId` chain, nested Frames included) is locked.
 *
 * The check is not tied to the Page: a scope is any id → node lookup whose nodes carry `parentId`
 * and `locked` / `data.locked`. Inner objects of a Diagram or MindMap pass their document's nodes
 * as the target scope and the host Diagram / MindMap node on the Page as an enclosing scope:
 *
 *   assertUnlocked('change', { nodes: innerNodesById, id: innerId }, { nodes: state.nodes, id: diagramId });
 */
import { CanvasToolError } from './types.ts';

export type LockAction = 'change' | 'move' | 'delete' | 'lay out';

/** The fields the check reads; Page nodes and Diagram / MindMap inner nodes both have them. */
export interface LockableNode {
  id: string;
  type?: string;
  parentId?: string;
  locked?: boolean;
  data?: { locked?: boolean; label?: string; title?: string };
}

export interface LockScope {
  nodes: Readonly<Record<string, LockableNode | undefined>>;
  /** The object in this scope: the target itself, or the container (e.g. a Diagram) holding it. */
  id: string;
}

export const isLocked = (node: LockableNode): boolean => Boolean(node.locked || node.data?.locked);

/** The first locked node among `id` and the Frames containing it within one scope, or null. */
export function findLockingNode({ nodes, id }: LockScope): LockableNode | null {
  const seen = new Set<string>();
  let current = nodes[id];
  while (current && !seen.has(current.id)) {
    if (isLocked(current)) return current;
    seen.add(current.id);
    current = current.parentId ? nodes[current.parentId] : undefined;
  }
  return null;
}

/**
 * Rejects the call with a `CanvasToolError` naming the locked object when `target`, a Frame
 * containing it, or any of the `enclosing` scopes (with their own containing Frames) is locked.
 */
export function assertUnlocked(action: LockAction, target: LockScope, ...enclosing: LockScope[]): void {
  for (const scope of [target, ...enclosing]) {
    const locked = findLockingNode(scope);
    if (!locked) continue;
    const targetName = describe(target.nodes[target.id], target.id);
    if (scope === target && locked.id === target.id) {
      throw new CanvasToolError(
        `${targetName} is locked (cannot ${action} it). Ask the user to unlock it first.`
      );
    }
    const kind = kindOf(locked);
    throw new CanvasToolError(
      `${targetName} is inside the locked ${kind} ${describe(locked, locked.id)} (cannot ${action} it). ` +
        `Ask the user to unlock the ${kind} first.`
    );
  }
}

function describe(node: LockableNode | undefined, id: string): string {
  const name = node?.data?.title || node?.data?.label;
  return name ? `"${id}" ("${name}")` : `"${id}"`;
}

function kindOf(node: LockableNode): string {
  switch (node.type) {
    case 'frame':
      return 'Frame';
    case 'diagram':
      return 'Diagram';
    case 'mindmap':
      return 'MindMap';
    default:
      return 'object';
  }
}
