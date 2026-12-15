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

/**
 * List form of `applyFrameDropContainment` for a flat node array (a Diagram document): returns a
 * new array in which every node in `ids` was captured by / released from a Frame with the drag-in
 * rules. Used by Diagram drops and by creation (an object created over a Frame joins it at once).
 */
export function applyFrameDropContainmentToList(nodes: NeuroNode[], ids: string[]): NeuroNode[] {
  if (ids.length === 0) return nodes;
  const nodesMap: Record<string, NeuroNode> = {};
  for (const n of nodes) nodesMap[n.id] = { ...n, position: { ...n.position } };
  applyFrameDropContainment(
    nodesMap,
    ids.map((id) => ({ id }))
  );
  return nodes.map((n) => nodesMap[n.id]);
}

/**
 * Frame outline capture / release (Page `captureNodesInFrame`, shared with every Diagram scope).
 * After the Frame outline changed: children whose center left the Frame are released (to the nearest
 * enclosing ancestor Frame, else the root with absolute coordinates) and enclosed objects become
 * children (Frame-relative position, Z-Order above the Frame). Mutates `nodesMap` in place.
 * `scopeNodeIds` limits the candidates (the Page passes the active page's ids).
 */
export function captureNodesInFrameBounds(
  nodesMap: Record<string, NeuroNode>,
  frameId: string,
  scopeNodeIds?: string[]
): { capturedIds: string[]; changed: boolean } {
  const capturedIds: string[] = [];
  let changed = false;
  const frame = nodesMap[frameId];
  if (!frame || frame.type !== 'frame' || frame.data?.collapsed) return { capturedIds, changed };

  const frameAbs = resolveAbsoluteNodePos(frame, nodesMap);
  const fx = frameAbs.x;
  const fy = frameAbs.y;
  const fw = frame.width || 360;
  const fh = frame.height || 260;
  const pageNodeIds = scopeNodeIds ?? Object.keys(nodesMap);

  // 1. Detach existing children whose center falls outside the shrunk Frame bounds
  for (const nid of pageNodeIds) {
    if (nid === frameId) continue;
    const node = nodesMap[nid];
    if (!node || node.parentId !== frameId || node.hidden) continue;

    const nw = node.width || 160;
    const nh = node.height || 60;
    const absX = fx + node.position.x;
    const absY = fy + node.position.y;
    const cx = absX + nw / 2;
    const cy = absY + nh / 2;

    if (cx < fx || cx > fx + fw || cy < fy || cy > fy + fh) {
      // Walk up ancestor Frames to find the nearest enclosing ancestor, or detach to root
      let targetParent: { id: string; absX: number; absY: number } | null = null;
      let ancId = frame.parentId;
      const visited = new Set<string>([frameId]);
      while (ancId && !visited.has(ancId)) {
        visited.add(ancId);
        const anc = nodesMap[ancId];
        if (!anc) break;
        if (anc.type === 'frame' && !anc.hidden && !anc.data?.collapsed) {
          const ancAbs = resolveAbsoluteNodePos(anc, nodesMap);
          const ancW = anc.width || 360;
          const ancH = anc.height || 260;
          if (cx >= ancAbs.x && cx <= ancAbs.x + ancW && cy >= ancAbs.y && cy <= ancAbs.y + ancH) {
            targetParent = { id: anc.id, absX: ancAbs.x, absY: ancAbs.y };
            break;
          }
        }
        ancId = anc.parentId;
      }

      if (targetParent) {
        node.parentId = targetParent.id;
        node.position = { x: absX - targetParent.absX, y: absY - targetParent.absY };
      } else {
        node.position = { x: absX, y: absY };
        delete node.parentId;
      }
      delete node.extent;
      changed = true;
    }
  }

  // 2. Capture enclosed objects (including Diagram and non-ancestor Frame) inside the Frame bounds
  for (const nid of pageNodeIds) {
    if (nid === frameId) continue;
    const node = nodesMap[nid];
    if (
      !node ||
      (node.parentId && node.parentId !== frame.parentId) ||
      node.hidden ||
      isNodeDescendantOf(frameId, nid, nodesMap)
    ) {
      continue;
    }
    const nw = node.width || 160;
    const nh = node.height || 60;
    const nodeAbs = resolveAbsoluteNodePos(node, nodesMap);
    const cx = nodeAbs.x + nw / 2;
    const cy = nodeAbs.y + nh / 2;

    if (cx >= fx && cx <= fx + fw && cy >= fy && cy <= fy + fh) {
      node.parentId = frameId;
      node.position = { x: nodeAbs.x - fx, y: nodeAbs.y - fy };
      node.zIndex = Math.max(node.zIndex ?? 1, (frame.zIndex ?? 0) + 1);
      propagateDescendantZOrder(nid, nodesMap);
      capturedIds.push(nid);
      changed = true;
    }
  }

  return { capturedIds, changed };
}

/**
 * Frame Fold (Page `toggleFrameCollapse`, shared with every Diagram scope): folding collapses the
 * Frame to 180x44 and recursively hides all descendants; unfolding restores the size and only
 * unhides descendants whose ancestors are all unfolded (an inner Frame keeps its own fold state).
 * Connectors touching affected objects follow. Mutates `nodesMap` / `edgesMap` in place.
 */
export function toggleFrameFold(
  nodesMap: Record<string, NeuroNode>,
  edgesMap: Record<string, { source: string; target: string; hidden?: boolean }>,
  frameId: string
): boolean {
  const frame = nodesMap[frameId];
  if (!frame || frame.type !== 'frame') return false;

  const nextCollapsed = !Boolean(frame.data?.collapsed);
  const affectedIdSet = new Set<string>();
  const allNodes = Object.values(nodesMap);

  if (nextCollapsed) {
    frame.data = {
      ...frame.data,
      collapsed: true,
      minWidth: frame.width || frame.data?.minWidth || 360,
      minHeight: frame.height || frame.data?.minHeight || 260,
    };
    frame.width = 180;
    frame.height = 44;

    // Recursively hide all descendants
    const queue: string[] = [frameId];
    const seen = new Set<string>([frameId]);
    while (queue.length > 0) {
      const currId = queue.shift()!;
      for (const node of allNodes) {
        if (node.parentId === currId && !seen.has(node.id)) {
          seen.add(node.id);
          node.hidden = true;
          affectedIdSet.add(node.id);
          queue.push(node.id);
        }
      }
    }
  } else {
    const restoredW = frame.data?.minWidth || 360;
    const restoredH = frame.data?.minHeight || 260;
    frame.data = { ...frame.data, collapsed: false };
    frame.width = restoredW;
    frame.height = restoredH;

    // Top-down restore: only unhide descendants whose ancestors are all unfolded
    const queue: string[] = [frameId];
    const seen = new Set<string>([frameId]);
    while (queue.length > 0) {
      const currId = queue.shift()!;
      const currNode = nodesMap[currId];
      if (!currNode || currNode.hidden || currNode.data?.collapsed) continue;
      for (const node of allNodes) {
        if (node.parentId === currId && !seen.has(node.id)) {
          seen.add(node.id);
          node.hidden = false;
          affectedIdSet.add(node.id);
          queue.push(node.id);
        }
      }
    }
  }

  for (const edge of Object.values(edgesMap)) {
    if (affectedIdSet.has(edge.source) || affectedIdSet.has(edge.target)) {
      if (nextCollapsed) {
        edge.hidden = true;
      } else {
        edge.hidden = Boolean(nodesMap[edge.source]?.hidden || nodesMap[edge.target]?.hidden);
      }
    }
  }
  return true;
}

/** Space kept between a Frame's outline and its contents (the top leaves room for the title bar). */
export const FRAME_CONTENT_PADDING = { side: 24, top: 48 } as const;

/**
 * Puts the objects `ids` into the Frame `frameId` (or, with `null`, out of every Frame to the top
 * level) by name rather than by where they are dropped. Absolute positions are kept; then:
 * - into a Frame: the Frame grows (never shrinks) until it encloses all of its contents again,
 * - out of every Frame: an object still lying over a Frame is moved just right of it, so the
 *   picture matches the membership (a later drag would otherwise capture it again).
 * Objects that would create a cycle (a Frame into itself or its own contents) are skipped.
 * Mutates `nodesMap` in place, like the other containment helpers.
 */
export function setNodesFrame(
  nodesMap: Record<string, NeuroNode>,
  ids: string[],
  frameId: string | null
): void {
  const frame = frameId ? nodesMap[frameId] : undefined;
  if (frameId && (!frame || frame.type !== 'frame')) return;
  const frameAbs = frame ? resolveAbsoluteNodePos(frame, nodesMap) : { x: 0, y: 0 };

  const released: string[] = [];
  for (const id of ids) {
    const node = nodesMap[id];
    if (!node || (frameId && isNodeDescendantOf(frameId, id, nodesMap))) continue;
    const abs = resolveAbsoluteNodePos(node, nodesMap);
    if (frame) {
      node.parentId = frame.id;
      node.position = { x: abs.x - frameAbs.x, y: abs.y - frameAbs.y };
      node.zIndex = Math.max(node.zIndex ?? 1, (frame.zIndex ?? 0) + 1);
      propagateDescendantZOrder(id, nodesMap);
    } else {
      node.position = abs;
      delete node.parentId;
      delete node.extent;
      released.push(id);
    }
  }

  if (frame) fitFrameToContents(nodesMap, frame);
  for (const id of released) moveOffFrames(nodesMap, nodesMap[id]);
}

/** Grows `frame` (moving its origin left / up when needed) so that every child lies inside it. */
function fitFrameToContents(nodesMap: Record<string, NeuroNode>, frame: NeuroNode): void {
  const children = Object.values(nodesMap).filter((n) => n.parentId === frame.id);
  if (children.length === 0) return;
  const { side, top } = FRAME_CONTENT_PADDING;
  const minX = Math.min(...children.map((n) => n.position.x));
  const minY = Math.min(...children.map((n) => n.position.y));
  const shiftX = Math.max(0, side - minX);
  const shiftY = Math.max(0, top - minY);
  if (shiftX > 0 || shiftY > 0) {
    frame.position = { x: frame.position.x - shiftX, y: frame.position.y - shiftY };
    for (const child of children) {
      child.position = { x: child.position.x + shiftX, y: child.position.y + shiftY };
    }
  }
  const maxX = Math.max(...children.map((n) => n.position.x + (n.width ?? 160)));
  const maxY = Math.max(...children.map((n) => n.position.y + (n.height ?? 60)));
  frame.width = Math.max((frame.width ?? 360) + shiftX, maxX + side);
  frame.height = Math.max((frame.height ?? 260) + shiftY, maxY + side);
}

/** Moves a top-level `node` whose center lies over an expanded Frame to just right of those Frames. */
function moveOffFrames(nodesMap: Record<string, NeuroNode>, node: NeuroNode): void {
  const width = node.width ?? 160;
  const height = node.height ?? 60;
  const cx = node.position.x + width / 2;
  const cy = node.position.y + height / 2;
  let right = -Infinity;
  for (const other of Object.values(nodesMap)) {
    if (other.type !== 'frame' || other.hidden || other.data?.collapsed) continue;
    if (isNodeDescendantOf(other.id, node.id, nodesMap)) continue;
    const abs = resolveAbsoluteNodePos(other, nodesMap);
    const fw = other.width ?? 360;
    const fh = other.height ?? 260;
    if (cx >= abs.x && cx <= abs.x + fw && cy >= abs.y && cy <= abs.y + fh) right = Math.max(right, abs.x + fw);
  }
  if (right > -Infinity) node.position = { x: right + 40, y: node.position.y };
}
