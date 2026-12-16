/**
 * Canvas Tools - the shared Lock check (ADR-0001, GLOSSARY "Lock")
 * Path: src/canvasTools/lock.ts
 *
 * Every tool that changes, moves, deletes or lays out an existing object calls `assertUnlocked`
 * (Connectors: `assertConnectorUnlocked`) before touching the store. An object counts as locked when it is locked itself or when any Frame
 * containing it (the `parentId` chain, nested Frames included) is locked.
 *
 * The check is not tied to the Page: a scope is any id → node lookup whose nodes carry `parentId`
 * and `locked` / `data.locked`. Inner objects of a Diagram or MindMap pass their document's nodes
 * as the target scope and the host Diagram / MindMap node on the Page as an enclosing scope:
 *
 *   assertUnlocked('change', { nodes: innerNodesById, id: innerId }, { nodes: state.nodes, id: diagramId });
 */
import { CanvasToolLockedError, type LockedObjectInfo } from './types.ts';
import { isLocked, type LockableNode } from '../utils/lockRule.ts';

export { isLocked, type LockableNode };

export type LockAction = 'change' | 'move' | 'delete' | 'lay out';

export interface LockScope {
  nodes: Readonly<Record<string, LockableNode | undefined>>;
  /** The object in this scope: the target itself, or the container (e.g. a Diagram) holding it. */
  id: string;
}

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
 * Why `target` cannot be touched, e.g. `"n1" ("Start") is locked` or
 * `"n1" is inside the locked Frame "f1" ("Box")`, or null when nothing in the way is locked.
 * `enclosing` scopes (e.g. the host Diagram on the Page) are checked with their own Frames.
 */
export function findLockReason(
  target: LockScope,
  ...enclosing: LockScope[]
): { reason: string; container?: string; locked: LockableNode } | null {
  for (const scope of [target, ...enclosing]) {
    const locked = findLockingNode(scope);
    if (!locked) continue;
    const targetName = describe(target.nodes[target.id], target.id);
    if (scope === target && locked.id === target.id) return { reason: `${targetName} is locked`, locked };
    const kind = kindOf(locked);
    return { reason: `${targetName} is inside the locked ${kind} ${describe(locked, locked.id)}`, container: kind, locked };
  }
  return null;
}

/**
 * Rejects the call with a `CanvasToolError` naming the locked object when `target`, a Frame
 * containing it, or any of the `enclosing` scopes (with their own containing Frames) is locked.
 */
export function assertUnlocked(action: LockAction, target: LockScope, ...enclosing: LockScope[]): void {
  const lock = findLockReason(target, ...enclosing);
  if (lock) {
    throw new CanvasToolLockedError(`${lock.reason} (cannot ${action} it). ${askToUnlock(lock.container)}`, lockedInfo(lock.locked));
  }
}

/**
 * The Lock check for a Connector: it may not be changed or deleted while the object at either end
 * (or a Frame containing that object) is locked. `nodes` is the scope both ends live in.
 */
export function assertConnectorUnlocked(
  action: LockAction,
  connector: { id: string; source: string; target: string },
  nodes: LockScope['nodes'],
  ...enclosing: LockScope[]
): void {
  for (const end of ['source', 'target'] as const) {
    const lock = findLockReason({ nodes, id: connector[end] }, ...enclosing);
    if (lock) {
      throw new CanvasToolLockedError(
        `cannot ${action} Connector "${connector.id}": its ${end} ${lock.reason}. ${askToUnlock(lock.container)}`,
        lockedInfo(lock.locked)
      );
    }
  }
}

/**
 * Rejects putting `objectId` into the Frame `frame.id` when that Frame, or a Frame containing it,
 * is locked (a locked Frame's content cannot change).
 */
export function assertFrameAcceptsObject(frame: LockScope, objectId: string): void {
  const locked = findLockingNode(frame);
  if (!locked) return;
  const kind = kindOf(locked);
  throw new CanvasToolLockedError(
    `cannot put "${objectId}" into the locked ${kind} ${describe(locked, locked.id)}. ${askToUnlock(kind)}`,
    lockedInfo(locked)
  );
}

const askToUnlock = (container?: string) =>
  container ? `Ask the user to unlock the ${container} first.` : 'Ask the user to unlock it first.';

function lockedInfo(node: LockableNode): LockedObjectInfo {
  const name = node.data?.label?.trim() || node.data?.title?.trim() || undefined;
  return { id: node.id, ...(node.type ? { type: node.type } : {}), ...(name ? { name } : {}) };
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
