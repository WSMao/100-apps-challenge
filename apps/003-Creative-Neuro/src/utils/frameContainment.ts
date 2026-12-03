/**
 * Creative-Neuro Frame Containment & Topology Utilities
 * Path: src/utils/frameContainment.ts
 */

import type { NeuroNode } from '../types/index.ts';
import { calculateFrameAutoGrowth } from '../engine/index.ts';

/**
 * Topologically sorts nodes so that every parent/ancestor appears strictly
 * before its descendants, preserving original relative order where possible.
 * Safely breaks cycles if malformed data exists.
 */
export function sortNodesTopologically(nodes: NeuroNode[]): NeuroNode[] {
  if (nodes.length <= 1) return nodes;

  const byId = new Map<string, NeuroNode>();
  for (const node of nodes) {
    byId.set(node.id, node);
  }

  const visited = new Set<string>();
  const visiting = new Set<string>();
  const result: NeuroNode[] = [];

  const visit = (node: NeuroNode) => {
    if (visited.has(node.id) || visiting.has(node.id)) return;
    visiting.add(node.id);

    if (node.parentId && node.parentId !== node.id) {
      const parent = byId.get(node.parentId);
      if (parent) {
        visit(parent);
      }
    }

    visiting.delete(node.id);
    if (!visited.has(node.id)) {
      visited.add(node.id);
      result.push(node);
    }
  };

  for (const node of nodes) {
    visit(node);
  }

  return result;
}

/**
 * Resolves a node's absolute canvas position by walking its parentId chain.
 * Cycle-safe.
 */
export function resolveAbsoluteNodePos(
  node: NeuroNode,
  nodesMap: Record<string, NeuroNode>
): { x: number; y: number } {
  let x = node.position?.x ?? 0;
  let y = node.position?.y ?? 0;
  let currParentId = node.parentId;
  const seen = new Set<string>([node.id]);

  while (currParentId && !seen.has(currParentId)) {
    seen.add(currParentId);
    const parent = nodesMap[currParentId];
    if (!parent) break;
    x += parent.position?.x ?? 0;
    y += parent.position?.y ?? 0;
    currParentId = parent.parentId;
  }

  return { x, y };
}

/**
 * Returns the nesting depth of a node (0 for root nodes). Cycle-safe.
 */
export function getNodeDepth(
  node: NeuroNode,
  nodesMap: Record<string, NeuroNode>
): number {
  let depth = 0;
  let currParentId = node.parentId;
  const seen = new Set<string>([node.id]);

  while (currParentId && !seen.has(currParentId)) {
    seen.add(currParentId);
    const parent = nodesMap[currParentId];
    if (!parent) break;
    depth += 1;
    currParentId = parent.parentId;
  }

  return depth;
}

/**
 * Returns true if `candidateId` is equal to `ancestorId` or is a descendant of `ancestorId`.
 * Used to prevent cyclic Frame parenting.
 */
export function isNodeDescendantOf(
  candidateId: string,
  ancestorId: string,
  nodesMap: Record<string, NeuroNode>
): boolean {
  if (candidateId === ancestorId) return true;
  let currId: string | undefined = candidateId;
  const seen = new Set<string>();

  while (currId && !seen.has(currId)) {
    seen.add(currId);
    const node: NeuroNode | undefined = nodesMap[currId];
    if (!node || !node.parentId) return false;
    if (node.parentId === ancestorId) return true;
    currId = node.parentId;
  }

  return false;
}

/**
 * Ensures all descendants of `parentId` have `zIndex` strictly higher than
 * their respective parent's `zIndex`.
 */
export function propagateDescendantZOrder(
  parentId: string,
  nodesMap: Record<string, NeuroNode>
): void {
  const queue: string[] = [parentId];
  const seen = new Set<string>([parentId]);

  while (queue.length > 0) {
    const currId = queue.shift()!;
    const curr = nodesMap[currId];
    if (!curr) continue;
    const minChildZ = (curr.zIndex ?? 0) + 1;

    for (const node of Object.values(nodesMap)) {
      if (node.parentId === currId && !seen.has(node.id)) {
        seen.add(node.id);
        node.zIndex = Math.max(node.zIndex ?? 1, minChildZ);
        queue.push(node.id);
      }
    }
  }
}

/**
 * Applies Frame drop containment, coordinate conversion, Z-Order elevation,
 * cycle prevention, and auto-growth for a list of dragged nodes.
 * Mutates `nodesMap` in-place (designed for Immer draft or plain state).
 */
export function applyFrameDropContainment(
  nodesMap: Record<string, NeuroNode>,
  draggedNodesList: Array<{
    id: string;
    position?: { x: number; y: number };
    width?: number;
    height?: number;
  }>,
  pageNodeIds?: string[]
): void {
  const allNodes = pageNodeIds
    ? pageNodeIds.map((id) => nodesMap[id]).filter((n): n is NeuroNode => Boolean(n))
    : Object.values(nodesMap);

  for (const dn of draggedNodesList) {
    const storeNode = nodesMap[dn.id];
    if (!storeNode) continue;

    // Compute current absolute position before any re-parenting
    const absPos = resolveAbsoluteNodePos(
      {
        ...storeNode,
        position: storeNode.position ?? dn.position ?? { x: 0, y: 0 },
      },
      nodesMap
    );

    const nodeW = dn.width ?? storeNode.width ?? 160;
    const nodeH = dn.height ?? storeNode.height ?? 60;
    const nodeCenter = {
      x: absPos.x + nodeW / 2,
      y: absPos.y + nodeH / 2,
    };

    // Candidate frames: expanded, visible, not self, and not a descendant of dn.id (cycle prevention)
    const candidateFrames = allNodes.filter(
      (n) =>
        n.type === 'frame' &&
        n.id !== dn.id &&
        !n.data?.collapsed &&
        !n.hidden &&
        !isNodeDescendantOf(n.id, dn.id, nodesMap)
    );

    // Find deepest enclosing frame (highest nesting depth, then highest zIndex)
    let matchedFrame: NeuroNode | null = null;
    let bestDepth = -1;
    let bestZ = -Infinity;

    for (const frame of candidateFrames) {
      const fw = frame.width ?? 360;
      const fh = frame.height ?? 260;
      const frameAbs = resolveAbsoluteNodePos(frame, nodesMap);

      if (
        nodeCenter.x >= frameAbs.x &&
        nodeCenter.x <= frameAbs.x + fw &&
        nodeCenter.y >= frameAbs.y &&
        nodeCenter.y <= frameAbs.y + fh
      ) {
        const depth = getNodeDepth(frame, nodesMap);
        const z = frame.zIndex ?? 0;
        if (depth > bestDepth || (depth === bestDepth && z > bestZ)) {
          matchedFrame = frame;
          bestDepth = depth;
          bestZ = z;
        }
      }
    }

    if (matchedFrame) {
      if (storeNode.parentId !== matchedFrame.id) {
        const matchedAbs = resolveAbsoluteNodePos(matchedFrame, nodesMap);
        storeNode.parentId = matchedFrame.id;
        storeNode.position = {
          x: absPos.x - matchedAbs.x,
          y: absPos.y - matchedAbs.y,
        };
      }

      storeNode.zIndex = Math.max(
        storeNode.zIndex ?? 1,
        (matchedFrame.zIndex ?? 0) + 1
      );
      propagateDescendantZOrder(storeNode.id, nodesMap);

      // Auto expand frame if near border
      const children = allNodes.filter((n) => n.parentId === matchedFrame!.id);
      const newDims = calculateFrameAutoGrowth(
        matchedFrame,
        children,
        storeNode.position,
        { width: nodeW, height: nodeH },
        40
      );
      const targetFrame = nodesMap[matchedFrame.id];
      if (targetFrame) {
        targetFrame.width = newDims.width;
        targetFrame.height = newDims.height;
      }
    } else if (storeNode.parentId) {
      // Detached from frame: convert relative position back to absolute
      storeNode.position = absPos;
      delete storeNode.parentId;
      delete storeNode.extent;
    }
  }
}
