/**
 * Recognized groups to Frames (spec #253, #306). Pure.
 * Path: src/imageToGraphic/diagramGroups.ts
 *
 * Decides which groups become Frames, who is in each and how Frames nest. Contradictory input is repaired and
 * reported through `skipped`: unknown / repeated members, a node claimed by two groups (the first group wins),
 * a parent group that does not exist or makes a loop, a group with nothing in it.
 */
import type { NeuroNodeData } from '../types/index.ts';
import type { ImageRecognition } from '../ai/recognition/types.ts';
import { groupStyleData } from './diagramStyle.ts';

export interface PlannedFrame {
  /** The recognized group id. */
  key: string;
  title: string;
  /** Recognized node ids directly inside this Frame (only nodes that were converted). */
  nodeIds: string[];
  parentKey?: string;
  style: Partial<NeuroNodeData>;
}

/** Frames, every parent before its children, in the order of the recognition. */
export function planFrames(recognition: ImageRecognition, convertedNodeIds: Map<string, string>, skipped: string[]): PlannedFrame[] {
  const groups = recognition.groups ?? [];
  const seen = new Set<string>();
  const accepted = groups.filter((group) => {
    if (seen.has(group.id)) {
      skipped.push(`duplicate group id "${group.id}"`);
      return false;
    }
    seen.add(group.id);
    return true;
  });
  const known = new Set(accepted.map((group) => group.id));

  // Parent links: only to a known, different group, and never around a loop.
  const parentOf = new Map<string, string>();
  for (const group of accepted) {
    const parent = group.parentGroupId;
    if (!parent) continue;
    if (!known.has(parent) || parent === group.id) {
      skipped.push(`group "${group.id}" is inside group "${parent}", which was not found, so it stands alone`);
      continue;
    }
    parentOf.set(group.id, parent);
  }
  for (const group of accepted) {
    const chain = new Set<string>([group.id]);
    for (let p = parentOf.get(group.id); p; p = parentOf.get(p)) {
      if (chain.has(p)) {
        skipped.push(`group "${group.id}" is inside itself through "${p}", so it stands alone`);
        parentOf.delete(group.id);
        break;
      }
      chain.add(p);
    }
  }

  // Members: a node belongs to the first group that names it; `groupId` on the node counts as naming it too.
  const owner = new Map<string, string>();
  const direct = new Map<string, string[]>(accepted.map((group) => [group.id, []]));
  const claim = (groupId: string, nodeId: string) => {
    if (!convertedNodeIds.has(nodeId)) {
      skipped.push(`group "${groupId}" lists node "${nodeId}", which was not found`);
      return;
    }
    const current = owner.get(nodeId);
    if (current === groupId) return;
    if (current) {
      skipped.push(`node "${nodeId}" is in groups "${current}" and "${groupId}"; it stays in "${current}"`);
      return;
    }
    owner.set(nodeId, groupId);
    direct.get(groupId)!.push(nodeId);
  };
  for (const group of accepted) for (const nodeId of group.memberIds ?? []) claim(group.id, nodeId);
  for (const node of recognition.nodes) {
    if (node.groupId && convertedNodeIds.has(node.id) && !owner.has(node.id) && known.has(node.groupId)) claim(node.groupId, node.id);
  }

  // A group with nothing in it (directly or through child groups) is not worth a Frame.
  const childrenOf = new Map<string, string[]>();
  for (const [child, parent] of parentOf) childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), child]);
  const hasContent = (id: string, guard = new Set<string>()): boolean => {
    if (guard.has(id)) return false;
    guard.add(id);
    return direct.get(id)!.length > 0 || (childrenOf.get(id) ?? []).some((child) => hasContent(child, guard));
  };
  const kept = accepted.filter((group) => {
    if (hasContent(group.id)) return true;
    skipped.push(`group "${group.id}" has no members, so no Frame was made`);
    return false;
  });
  const keptIds = new Set(kept.map((group) => group.id));

  // Parents before children.
  const ordered: PlannedFrame[] = [];
  const placed = new Set<string>();
  const place = (id: string) => {
    if (placed.has(id) || !keptIds.has(id)) return;
    const parent = parentOf.get(id);
    if (parent) place(parent);
    placed.add(id);
    const group = kept.find((candidate) => candidate.id === id)!;
    ordered.push({
      key: id,
      title: group.title?.trim() || id,
      nodeIds: direct.get(id)!,
      ...(parent && keptIds.has(parent) ? { parentKey: parent } : {}),
      style: groupStyleData(group, skipped),
    });
  };
  for (const group of kept) place(group.id);
  return ordered;
}
