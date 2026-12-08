/**
 * Creative-Neuro Shared Interaction Layer: multi-selection / Logical Group bounds
 * Path: src/engine/interaction/selectionBounds.ts
 *
 * The bounding rectangle around a multi-selection (and the Logical Group outline) shared by the
 * Page canvas and every Diagram scope, so both draw exactly the same outline.
 */

import type { NeuroNode } from '../../types/index.ts';

export function resolveNodeAbsolutePosition(
  node: NeuroNode,
  nodeMap: Map<string, NeuroNode>
): { x: number; y: number } {
  let absX = node.position?.x ?? 0;
  let absY = node.position?.y ?? 0;
  let currParent = node.parentId;
  const seen = new Set<string>();
  while (currParent && !seen.has(currParent)) {
    seen.add(currParent);
    const parent = nodeMap.get(currParent);
    if (!parent) break;
    absX += parent.position?.x ?? 0;
    absY += parent.position?.y ?? 0;
    currParent = parent.parentId;
  }
  return { x: absX, y: absY };
}

export function computeSelectionBounds(
  nodes: NeuroNode[],
  selectedNodeIds: string[]
) {
  const selectedSet = new Set(selectedNodeIds);
  const targetNodes = nodes.filter((n) => selectedSet.has(n.id));
  if (targetNodes.length < 2) return null;

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of targetNodes) {
    if (!n.position || typeof n.position.x !== 'number' || typeof n.position.y !== 'number') {
      continue;
    }
    const absPos = resolveNodeAbsolutePosition(n, nodeMap);
    const w = n.width || 160;
    const h = n.height || 60;
    minX = Math.min(minX, absPos.x);
    minY = Math.min(minY, absPos.y);
    maxX = Math.max(maxX, absPos.x + w);
    maxY = Math.max(maxY, absPos.y + h);
  }

  if (!isFinite(minX) || !isFinite(minY) || !isFinite(maxX) || !isFinite(maxY)) {
    return null;
  }

  const firstGid = targetNodes[0]?.groupId || targetNodes[0]?.data?.groupId;
  const isCommonGroup =
    Boolean(firstGid) &&
    targetNodes.every((n) => (n.groupId || n.data?.groupId) === firstGid);

  const pad = 12;
  return {
    x: minX - pad,
    y: minY - pad,
    width: maxX - minX + pad * 2,
    height: maxY - minY + pad * 2,
    count: targetNodes.length,
    isGroup: isCommonGroup,
    groupId: firstGid,
  };
}

