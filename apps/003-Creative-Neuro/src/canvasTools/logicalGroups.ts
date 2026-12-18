/**
 * Canvas Tools - Logical Group membership (GLOSSARY "Logical Group")
 * Path: src/canvasTools/logicalGroups.ts
 *
 * Selecting one member of a Logical Group by hand selects the whole group, so tools that move,
 * align or restack named objects work on the whole group too (`withLogicalGroupMates`).
 */
import type { NeuroNode } from '../types/index.ts';

type GroupedNode = Pick<NeuroNode, 'groupId'> & { data?: { groupId?: string } };

/** The Logical Group `node` belongs to, if any. */
export const groupIdOf = (node: GroupedNode | undefined): string | undefined =>
  node?.groupId || node?.data?.groupId || undefined;

/** The members of Logical Group `groupId` among `scopeIds` (e.g. the current Page's objects), in that order. */
export function logicalGroupMembers(
  nodes: Readonly<Record<string, GroupedNode | undefined>>,
  scopeIds: readonly string[],
  groupId: string
): string[] {
  return scopeIds.filter((id) => groupIdOf(nodes[id]) === groupId);
}

/**
 * `ids` (without duplicates, in the given order) followed by the other members of their Logical
 * Groups among `scopeIds`, as a manual selection of those objects would select them.
 */
export function withLogicalGroupMates(
  nodes: Readonly<Record<string, GroupedNode | undefined>>,
  scopeIds: readonly string[],
  ids: readonly string[]
): string[] {
  const result = new Set(ids);
  for (const id of ids) {
    const groupId = groupIdOf(nodes[id]);
    if (groupId) for (const member of logicalGroupMembers(nodes, scopeIds, groupId)) result.add(member);
  }
  return [...result];
}
