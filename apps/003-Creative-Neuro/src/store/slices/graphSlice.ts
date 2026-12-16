/**
 * Creative-Neuro Store Subsystem - Graph Operations Slice (Nodes & Edges)
 * Path: src/store/slices/graphSlice.ts
 */

import type { Connection } from '@xyflow/react';
import type {
  NeuroNode,
  NeuroEdge,
  NeuroEdgeData,
  NeuroNodeData,
  NeuroNodeType,
  Point,
  FlowDirection,
  EdgeRoutingType,
  NodeStyle,
} from '../../types/index.ts';
import { normalizeDirection } from '../../engine/layout/elkEngine.ts';
import {
  pageDefaultRouting,
  pageObjectsLayout,
  relayoutActivePageIfContinuous,
  relayoutPageInDraft,
  writePageObjectsLayoutInDraft,
  type PageObjectsLayout,
} from './pageLayout.ts';
import {
  resolveLastUsedToolPatch,
  resolveNewNodeDefaults,
} from '../../engine/interaction/nodeDefaults.ts';
import { buildLastCreatedTypePayload } from '../../engine/interaction/interactionCreate.ts';
import { createMindMapDiagramPayload } from '../../engine/mindmap/mindmapEngine.ts';
import {
  createDefaultMindMapDocument,
  createStandaloneMindMapPayload,
} from '../../engine/mindmap/mindmapDocumentEngine.ts';
import {
  createDefaultDiagramDocument,
  createStandaloneDiagramPayload,
} from '../../engine/diagram/diagramDocumentEngine.ts';
import {
  calculateAlignmentPositions,
  type AlignmentActionType,
} from '../../engine/geometry/alignmentEngine.ts';
import {
  resolveAbsoluteNodePos,
  isNodeDescendantOf,
  propagateDescendantZOrder,
  captureNodesInFrameBounds,
  applyFrameDropContainment,
  moveNodesIntoFrame,
  moveNodesOutOfFrames,
  toggleFrameFold,
} from '../../utils/frameContainment.ts';
import type { StoreSet, StoreGet } from './types.ts';
import { messages } from '../../i18n/index.ts';

/**
 * As at the end of a manual drag: Connectors attached to a moved / resized object drop their
 * hand-placed step route (stepPoints / stepOffset). Mutates the draft `edges`.
 */
function resetStepRoutesOf(edges: Record<string, NeuroEdge>, nodeIds: ReadonlySet<string>): void {
  for (const edge of Object.values(edges)) {
    const geometry = edge.data?.geometry;
    if ((nodeIds.has(edge.source) || nodeIds.has(edge.target)) && geometry && (geometry.stepPoints || geometry.stepOffset)) {
      edge.data!.geometry = { ...geometry, stepPoints: undefined, stepOffset: undefined };
    }
  }
}

/**
 * Calculates the pair of connection handles (top, right, bottom, left)
 * between two nodes that has the minimum Euclidean distance.
 */
export function findOptimalHandlePair(
  nodeA: NeuroNode,
  nodeB: NeuroNode
): {
  sourceHandle: 'top' | 'right' | 'bottom' | 'left';
  targetHandle: 'top' | 'right' | 'bottom' | 'left';
} {
  const wA = nodeA.width || 160;
  const hA = nodeA.height || 60;
  const posA = nodeA.position;

  const wB = nodeB.width || 160;
  const hB = nodeB.height || 60;
  const posB = nodeB.position;

  const portsA: Record<'top' | 'right' | 'bottom' | 'left', { x: number; y: number }> = {
    top: { x: posA.x + wA / 2, y: posA.y },
    right: { x: posA.x + wA, y: posA.y + hA / 2 },
    bottom: { x: posA.x + wA / 2, y: posA.y + hA },
    left: { x: posA.x, y: posA.y + hA / 2 },
  };

  const portsB: Record<'top' | 'right' | 'bottom' | 'left', { x: number; y: number }> = {
    top: { x: posB.x + wB / 2, y: posB.y },
    right: { x: posB.x + wB, y: posB.y + hB / 2 },
    bottom: { x: posB.x + wB / 2, y: posB.y + hB },
    left: { x: posB.x, y: posB.y + hB / 2 },
  };

  const sides: ('top' | 'right' | 'bottom' | 'left')[] = ['top', 'right', 'bottom', 'left'];

  let bestDist = Infinity;
  let bestPair: {
    sourceHandle: 'top' | 'right' | 'bottom' | 'left';
    targetHandle: 'top' | 'right' | 'bottom' | 'left';
  } = {
    sourceHandle: 'right',
    targetHandle: 'left',
  };

  for (const sA of sides) {
    for (const sB of sides) {
      const pA = portsA[sA];
      const pB = portsB[sB];
      const dist = Math.hypot(pA.x - pB.x, pA.y - pB.y);
      if (dist < bestDist) {
        bestDist = dist;
        bestPair = { sourceHandle: sA, targetHandle: sB };
      }
    }
  }

  return bestPair;
}

const ELK_TO_ORIENTATION = { DOWN: 'TB', RIGHT: 'LR', UP: 'BT', LEFT: 'RL' } as const;

function stepZOrder(
  set: StoreSet,
  nodeIdOrIds: string | string[],
  direction: 1 | -1
): void {
  set((state) => {
    const ids = Array.isArray(nodeIdOrIds) ? nodeIdOrIds : [nodeIdOrIds];
    const targetSet = new Set(ids);
    const activePage = state.pages[state.activePageId];
    const pageNodes = (activePage ? activePage.nodeIds : Object.keys(state.nodes))
      .map((id) => state.nodes[id])
      .filter((n): n is NeuroNode => Boolean(n));
    if (pageNodes.length < 2) return;

    const sorted = [...pageNodes].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
    // Ensure strictly increasing zIndex values so ties can step cleanly
    for (let i = 0; i < sorted.length; i++) {
      if (i === 0) {
        sorted[i].zIndex = sorted[i].zIndex ?? 1;
      } else if ((sorted[i].zIndex ?? 0) <= (sorted[i - 1].zIndex ?? 0)) {
        sorted[i].zIndex = (sorted[i - 1].zIndex ?? 0) + 1;
      }
    }

    const start = direction === 1 ? sorted.length - 2 : 1;
    const end = direction === 1 ? -1 : sorted.length;
    const step = direction === 1 ? -1 : 1;
    for (let i = start; i !== end; i += step) {
      const neighborIdx = i + direction;
      if (targetSet.has(sorted[i].id) && !targetSet.has(sorted[neighborIdx].id)) {
        const tmpZ = sorted[i].zIndex!;
        sorted[i].zIndex = sorted[neighborIdx].zIndex!;
        sorted[neighborIdx].zIndex = tmpZ;
        [sorted[i], sorted[neighborIdx]] = [sorted[neighborIdx], sorted[i]];
      }
    }
    if (activePage) activePage.updatedAt = Date.now();
    state.project.updatedAt = Date.now();
  });
}

/**
 * An object created over an expanded Frame joins it at once (same rules as a drag-in: innermost
 * Frame by center, Frame-relative position, Z-Order above it). Skipped when the caller already
 * chose a parent. Runs inside the creating `set`, so Undo removes the node in one step.
 */
function adoptIntoFrame(
  state: { nodes: Record<string, NeuroNode>; pages: Record<string, { nodeIds: string[] }> },
  nodeId: string,
  explicitParentId: string | undefined,
  pageId: string
): void {
  if (explicitParentId) return;
  applyFrameDropContainment(state.nodes, [{ id: nodeId }], state.pages[pageId]?.nodeIds);
}

export const createGraphSlice = (set: StoreSet, get: StoreGet) => ({
  addNode: (
    nodeData: Omit<Partial<NeuroNode>, 'data'> & {
      type?: NeuroNodeType;
      data?: Partial<NeuroNodeData>;
    }
  ): string => {
    const id =
      nodeData.id ||
      `node-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const activePageId = get().activePageId;

    set((state) => {
      const isDark = state.themeMode === 'dark';
      const resolved = resolveNewNodeDefaults(nodeData, isDark);
      const resolvedType: NeuroNodeType = resolved.type;
      const defaultData: NeuroNodeData = resolved.data;

      const newNode: NeuroNode = {
        id,
        type: resolvedType,
        position: nodeData.position || { x: 100, y: 100 },
        width: resolved.width,
        height: resolved.height,
        parentId: nodeData.parentId,
        extent: nodeData.extent,
        locked: resolved.locked,
        data: defaultData,
        zIndex: resolved.zIndex,
      };

      state.nodes[id] = newNode;
      adoptIntoFrame(state, id, nodeData.parentId, activePageId);

      // Last-Used Tool: one session-only value shared with every Diagram scope
      const lastUsed = resolveLastUsedToolPatch(nodeData, resolved);
      if (lastUsed) {
        state.lastCreatedNodeType = lastUsed.lastCreatedNodeType;
        if (lastUsed.lastCreatedShapeType) state.lastCreatedShapeType = lastUsed.lastCreatedShapeType;
        if (lastUsed.lastCreatedDiagramKind) {
          state.lastCreatedDiagramKind = lastUsed.lastCreatedDiagramKind;
          if (!newNode.data.diagramKind) {
            newNode.data.diagramKind = lastUsed.lastCreatedDiagramKind;
          }
        }
      }

      const page = state.pages[activePageId];
      if (page) {
        if (!page.nodeIds.includes(id)) {
          page.nodeIds.push(id);
        }
        page.updatedAt = Date.now();
      }
      relayoutActivePageIfContinuous(state);
      state.project.updatedAt = Date.now();
    });

    return id;
  },

  spawnNodeForLastCreatedType: (centerPos: Point): string => {
    const state = get();
    const targetType = state.lastCreatedNodeType || 'shape';
    const isDark = state.themeMode === 'dark';

    const newNodeId = state.addNode(
      buildLastCreatedTypePayload(state.lastCreatedNodeType || 'shape', centerPos, {
        isDark,
        shapeType: state.lastCreatedShapeType || 'rounded',
        diagramKind: state.lastCreatedDiagramKind || 'flowchart',
      })
    );

    state.setSelectedNodes([newNodeId]);
    return newNodeId;
  },

  addConnectedNode: (
    nodeData: Omit<Partial<NeuroNode>, 'data'> & {
      type?: NeuroNodeType;
      data?: Partial<NeuroNodeData>;
    },
    edgeData?: Omit<NeuroEdge, 'id'> & { id?: string }
  ): { nodeId: string; edgeId?: string } => {
    const nodeId =
      nodeData.id ||
      `node-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const activePageId = get().activePageId;
    const defaultRouting = pageDefaultRouting(get());

    let edgeId: string | undefined;
    if (edgeData) {
      edgeId =
        edgeData.id ||
        `edge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    }

    set((state) => {
      const isTextType = nodeData.type === 'text';
      const isLocked = Boolean(nodeData.locked ?? nodeData.data?.locked ?? false);
      const defaultData: NeuroNodeData = {
        ...nodeData.data,
        label: nodeData.data?.label || (isTextType ? messages().defaults.typeText : messages().defaults.newNode),
        locked: isLocked,
        shapeType: nodeData.data?.shapeType || (isTextType ? undefined : 'rounded'),
        backgroundColor: isTextType
          ? (nodeData.data?.backgroundColor || 'transparent')
          : (nodeData.data?.backgroundColor || '#ffffff'),
        borderColor: isTextType
          ? (nodeData.data?.borderColor || 'transparent')
          : (nodeData.data?.borderColor || '#94a3b8'),
        borderWidth: isTextType
          ? (nodeData.data?.borderWidth ?? 0)
          : (nodeData.data?.borderWidth ?? 1.5),
        color: nodeData.data?.color || (isTextType ? undefined : '#0f172a'),
        fontSize: nodeData.data?.fontSize || 14,
        textAlign: nodeData.data?.textAlign || 'center',
      };

      const newNode: NeuroNode = {
        id: nodeId,
        type: nodeData.type || 'shape',
        position: nodeData.position || { x: 100, y: 100 },
        width: nodeData.width || 160,
        height: nodeData.height || 60,
        parentId: nodeData.parentId,
        extent: nodeData.extent,
        locked: isLocked,
        data: defaultData,
        zIndex: nodeData.zIndex || 1,
      };

      state.nodes[nodeId] = newNode;

      const page = state.pages[activePageId];
      if (page) {
        if (!page.nodeIds.includes(nodeId)) {
          page.nodeIds.push(nodeId);
        }
      }
      adoptIntoFrame(state, nodeId, nodeData.parentId, activePageId);

      if (edgeData && edgeId) {
        const routing = (edgeData.type as EdgeRoutingType) || defaultRouting;
        const newEdge: NeuroEdge = {
          id: edgeId,
          source: edgeData.source,
          target: edgeData.target || nodeId,
          sourceHandle: edgeData.sourceHandle,
          targetHandle: edgeData.targetHandle,
          type: routing,
          label: edgeData.label,
          animated: edgeData.animated,
          style: edgeData.style,
          data: {
            routingType: routing,
            ...edgeData.data,
          },
        };

        state.edges[edgeId] = newEdge;
        if (page) {
          if (!page.edgeIds.includes(edgeId)) {
            page.edgeIds.push(edgeId);
          }
        }
      }

      state.selectedNodeIds = [nodeId];
      state.selectedEdgeIds = [];

      relayoutActivePageIfContinuous(state);
      if (page) {
        page.updatedAt = Date.now();
      }
      state.project.updatedAt = Date.now();
    });

    return { nodeId, edgeId };
  },

  updateNodePosition: (id: string, position: Point) => {
    set((state) => {
      const node = state.nodes[id];
      if (node && !node.locked && !node.data?.locked) {
        node.position = position;
        const page = state.pages[state.activePageId];
        if (page) {
          page.updatedAt = Date.now();
        }
        state.project.updatedAt = Date.now();
      }
    });
  },

  setNodeBounds: (id: string, bounds: { position?: Point; width?: number; height?: number }) => {
    const current = get().nodes[id];
    if (!current) return;
    const moves =
      bounds.position !== undefined &&
      (bounds.position.x !== current.position.x || bounds.position.y !== current.position.y);
    const resizes =
      (bounds.width !== undefined && bounds.width !== current.width) ||
      (bounds.height !== undefined && bounds.height !== current.height);
    if (!moves && !resizes) return;
    set((state) => {
      const node = state.nodes[id];
      if (!node) return;
      if (moves) node.position = { ...bounds.position! };
      if (bounds.width !== undefined) node.width = bounds.width;
      if (bounds.height !== undefined) node.height = bounds.height;
      resetStepRoutesOf(state.edges, new Set([id]));
      const page = state.pages[state.activePageId];
      if (page) page.updatedAt = Date.now();
      state.project.updatedAt = Date.now();
    });
  },

  dropNodesIntoFrames: (ids: string[]) => {
    set((state) => {
      const page = state.pages[state.activePageId];
      const dropped = ids.filter((id) => state.nodes[id]).map((id) => ({ id }));
      if (dropped.length === 0) return;
      applyFrameDropContainment(state.nodes, dropped, page?.nodeIds);
      if (page) page.updatedAt = Date.now();
      state.project.updatedAt = Date.now();
    });
  },

  moveNodesToFrame: (ids: string[], frameId: string | null) => {
    set((state) => {
      const moved = ids.filter((id) => state.nodes[id]);
      if (moved.length === 0) return;
      if (frameId) moveNodesIntoFrame(state.nodes, moved, frameId);
      else moveNodesOutOfFrames(state.nodes, moved);
      // As at the end of a manual drag, Connectors of moved objects drop their hand-placed step route.
      resetStepRoutesOf(state.edges, new Set(moved));
      const page = state.pages[state.activePageId];
      if (page) page.updatedAt = Date.now();
      state.project.updatedAt = Date.now();
    });
  },

  updateNodeData: (id: string, patch: Partial<NeuroNodeData>) => {
    const currentNode = get().nodes[id];
    if (!currentNode) return;
    const currentData = currentNode.data as Record<string, any> | undefined;
    let hasDataChange = false;
    if (currentData) {
      for (const key of Object.keys(patch)) {
        if (key === 'locked') continue;
        if (currentData[key] !== (patch as any)[key]) {
          hasDataChange = true;
          break;
        }
      }
    } else {
      hasDataChange = true;
    }

    const hasLockChange = patch.locked !== undefined && Boolean(currentNode.locked) !== Boolean(patch.locked);
    if (!hasDataChange && !hasLockChange) {
      return;
    }

    set((state) => {
      const node = state.nodes[id];
      if (node) {
        node.data = {
          ...node.data,
          ...patch,
        };
        if (patch.locked !== undefined) {
          node.locked = Boolean(patch.locked);
        }
        const page = state.pages[state.activePageId];
        if (page) {
          page.updatedAt = Date.now();
        }
        state.project.updatedAt = Date.now();
      }
    });
  },

  batchUpdateNodeData: (ids: string[], patch: Partial<NeuroNodeData>) => {
    if (!ids || ids.length === 0) return;
    set((state) => {
      for (const id of ids) {
        const node = state.nodes[id];
        if (node) {
          node.data = {
            ...node.data,
            ...patch,
          };
          if (patch.locked !== undefined) {
            node.locked = Boolean(patch.locked);
          }
        }
      }
      const page = state.pages[state.activePageId];
      if (page) {
        page.updatedAt = Date.now();
      }
      state.project.updatedAt = Date.now();
    });
  },

  removeNode: (id: string) => {
    set((state) => {
      const removedParent = state.nodes[id];

      // Unparent child nodes if id was a container / frame (convert to absolute coordinates)
      for (const node of Object.values(state.nodes)) {
        if (node.parentId === id) {
          if (removedParent) {
            node.position = {
              x: removedParent.position.x + node.position.x,
              y: removedParent.position.y + node.position.y,
            };
          }
          if (node.hidden) {
            node.hidden = false;
          }
          delete node.parentId;
          delete node.extent;
        }
      }

      delete state.nodes[id];

      for (const page of Object.values(state.pages)) {
        page.nodeIds = page.nodeIds.filter((nid) => nid !== id);
      }

      const edgesToDelete: string[] = [];
      for (const [edgeId, edge] of Object.entries(state.edges)) {
        if (edge.source === id || edge.target === id) {
          edgesToDelete.push(edgeId);
          delete state.edges[edgeId];
        }
      }

      for (const page of Object.values(state.pages)) {
        page.edgeIds = page.edgeIds.filter((eid) => !edgesToDelete.includes(eid));
      }

      state.selectedNodeIds = state.selectedNodeIds.filter((nid) => nid !== id);
      state.selectedEdgeIds = state.selectedEdgeIds.filter(
        (eid) => !edgesToDelete.includes(eid)
      );
      if (state.focusedMindMapId === id || state.focusedMindMapPath[0] === id) {
        state.focusedMindMapId = null;
        state.focusedMindMapPath = [];
      }
      if (state.activeMindMapSelection?.mindmapPath[0] === id) {
        state.activeMindMapSelection = null;
      }
      if (state.focusedNestedDiagramTarget?.mindmapPath[0] === id) {
        state.focusedNestedDiagramTarget = null;
      }

      relayoutActivePageIfContinuous(state);
      const page = state.pages[state.activePageId];
      if (page) {
        page.updatedAt = Date.now();
      }
      state.project.updatedAt = Date.now();
    });
  },

  deleteNodes: (ids: string[]) => {
    if (!ids || ids.length === 0) return;
    const idSet = new Set(ids);

    set((state) => {
      // 1. Unparent child nodes of deleted containers/frames FIRST, converting relative -> absolute coordinates
      for (const node of Object.values(state.nodes)) {
        if (node.parentId && idSet.has(node.parentId) && !idSet.has(node.id)) {
          let absX = node.position.x;
          let absY = node.position.y;
          let currParentId: string | undefined = node.parentId;
          const seen = new Set<string>();
          while (currParentId && !seen.has(currParentId)) {
            seen.add(currParentId);
            const parent: NeuroNode | undefined = state.nodes[currParentId];
            if (!parent) break;
            absX += parent.position.x;
            absY += parent.position.y;
            currParentId = parent.parentId;
          }
          node.position = { x: absX, y: absY };
          if (node.hidden) {
            node.hidden = false;
          }
          delete node.parentId;
          delete node.extent;
        }
      }

      // 2. Delete nodes
      for (const id of ids) {
        delete state.nodes[id];
      }

      // 3. Purge node IDs from all pages
      for (const page of Object.values(state.pages)) {
        page.nodeIds = page.nodeIds.filter((nid) => !idSet.has(nid));
      }

      // 4. Cascade delete incident edges across all pages
      const edgesToDelete: string[] = [];
      for (const [edgeId, edge] of Object.entries(state.edges)) {
        if (idSet.has(edge.source) || idSet.has(edge.target)) {
          edgesToDelete.push(edgeId);
          delete state.edges[edgeId];
        }
      }

      const edgeDeleteSet = new Set(edgesToDelete);
      for (const page of Object.values(state.pages)) {
        page.edgeIds = page.edgeIds.filter((eid) => !edgeDeleteSet.has(eid));
      }

      // 5. Sanitize selection arrays and editing state
      state.selectedNodeIds = state.selectedNodeIds.filter((nid) => !idSet.has(nid));
      state.selectedEdgeIds = state.selectedEdgeIds.filter(
        (eid) => !edgeDeleteSet.has(eid)
      );
      if (state.editingNodeId && idSet.has(state.editingNodeId)) {
        state.editingNodeId = null;
        state.editingInitialValue = null;
      }
      if (
        (state.focusedMindMapId && idSet.has(state.focusedMindMapId)) ||
        (state.focusedMindMapPath[0] && idSet.has(state.focusedMindMapPath[0]))
      ) {
        state.focusedMindMapId = null;
        state.focusedMindMapPath = [];
      }
      if (
        state.activeMindMapSelection?.mindmapPath[0] &&
        idSet.has(state.activeMindMapSelection.mindmapPath[0])
      ) {
        state.activeMindMapSelection = null;
      }
      if (
        state.focusedNestedDiagramTarget?.mindmapPath[0] &&
        idSet.has(state.focusedNestedDiagramTarget.mindmapPath[0])
      ) {
        state.focusedNestedDiagramTarget = null;
      }

      // 6. Continuous Auto Layout (same transaction => same Undo step), then timestamps
      relayoutActivePageIfContinuous(state);
      const page = state.pages[state.activePageId];
      if (page) {
        page.updatedAt = Date.now();
      }
      state.project.updatedAt = Date.now();
    });
  },

  deleteFrameWithContent: (frameId: string) => {
    const state = get();
    if (!state.nodes[frameId]) return;
    const toDelete = new Set<string>([frameId]);
    let added = true;
    while (added) {
      added = false;
      for (const node of Object.values(state.nodes)) {
        if (node.parentId && toDelete.has(node.parentId) && !toDelete.has(node.id)) {
          toDelete.add(node.id);
          added = true;
        }
      }
    }
    get().deleteNodes(Array.from(toDelete));
  },

  addEdge: (edgeData: Omit<NeuroEdge, 'id'> & { id?: string }): string => {
    const id =
      edgeData.id ||
      `edge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const activePageId = get().activePageId;
    const defaultRouting = pageDefaultRouting(get());
    const routing = (edgeData.type as EdgeRoutingType) || defaultRouting;

    set((state) => {
      const newEdge: NeuroEdge = {
        id,
        source: edgeData.source,
        target: edgeData.target,
        sourceHandle: edgeData.sourceHandle,
        targetHandle: edgeData.targetHandle,
        type: routing,
        label: edgeData.label,
        animated: edgeData.animated,
        style: edgeData.style,
        data: {
          routingType: routing,
          ...edgeData.data,
        },
      };

      state.edges[id] = newEdge;

      const page = state.pages[activePageId];
      if (page) {
        if (!page.edgeIds.includes(id)) {
          page.edgeIds.push(id);
        }
        page.updatedAt = Date.now();
      }
      relayoutActivePageIfContinuous(state);
      state.project.updatedAt = Date.now();
    });

    return id;
  },

  removeEdge: (id: string) => {
    set((state) => {
      delete state.edges[id];

      for (const page of Object.values(state.pages)) {
        page.edgeIds = page.edgeIds.filter((eid) => eid !== id);
      }

      state.selectedEdgeIds = state.selectedEdgeIds.filter((eid) => eid !== id);

      relayoutActivePageIfContinuous(state);
      const page = state.pages[state.activePageId];
      if (page) {
        page.updatedAt = Date.now();
      }
      state.project.updatedAt = Date.now();
    });
  },

  updateEdgeData: (id: string, patch: Partial<NeuroEdgeData>) => {
    set((state) => {
      const edge = state.edges[id];
      if (edge) {
        edge.data = {
          ...edge.data,
          ...patch,
        };
        if (patch.routingType) {
          edge.type = patch.routingType;
        }
        const page = state.pages[state.activePageId];
        if (page) {
          page.updatedAt = Date.now();
        }
        state.project.updatedAt = Date.now();
      }
    });
  },

  batchUpdateEdgeData: (ids: string[], patch: Partial<NeuroEdgeData>) => {
    if (!ids || ids.length === 0) return;
    set((state) => {
      for (const id of ids) {
        const edge = state.edges[id];
        if (edge) {
          edge.data = {
            ...edge.data,
            ...patch,
          };
          if (patch.routingType) {
            edge.type = patch.routingType;
          }
        }
      }
      const page = state.pages[state.activePageId];
      if (page) {
        page.updatedAt = Date.now();
      }
      state.project.updatedAt = Date.now();
    });
  },

  reconnectEdge: (edgeId: string, newConnection: Connection) => {
    set((state) => {
      const edge = state.edges[edgeId];
      if (!edge || !newConnection.source || !newConnection.target) return;
      const nextSourceHandle = newConnection.sourceHandle || undefined;
      const nextTargetHandle = newConnection.targetHandle || undefined;
      const sourceChanged =
        edge.source !== newConnection.source ||
        (edge.sourceHandle || undefined) !== nextSourceHandle;
      const targetChanged =
        edge.target !== newConnection.target ||
        (edge.targetHandle || undefined) !== nextTargetHandle;

      edge.source = newConnection.source;
      edge.target = newConnection.target;
      edge.sourceHandle = nextSourceHandle;
      edge.targetHandle = nextTargetHandle;
      if (edge.data) {
        if (sourceChanged) {
          delete edge.data.sourceAnchor;
        }
        if (targetChanged) {
          delete edge.data.targetAnchor;
        }
      }
      relayoutActivePageIfContinuous(state);
      const page = state.pages[state.activePageId];
      if (page) {
        page.updatedAt = Date.now();
      }
      state.project.updatedAt = Date.now();
    });
  },

  deleteEdges: (ids: string[]) => {
    if (!ids || ids.length === 0) return;
    const idSet = new Set(ids);

    set((state) => {
      for (const id of ids) {
        delete state.edges[id];
      }

      for (const page of Object.values(state.pages)) {
        page.edgeIds = page.edgeIds.filter((eid) => !idSet.has(eid));
      }

      state.selectedEdgeIds = state.selectedEdgeIds.filter(
        (eid) => !idSet.has(eid)
      );

      relayoutActivePageIfContinuous(state);
      const page = state.pages[state.activePageId];
      if (page) {
        page.updatedAt = Date.now();
      }
      state.project.updatedAt = Date.now();
    });
  },

  batchDelete: (nodeIds: string[] = [], edgeIds: string[] = []) => {
    const nIds = nodeIds || [];
    const eIds = edgeIds || [];
    if (nIds.length === 0 && eIds.length === 0) return;

    const nodeIdSet = new Set(nIds);
    const edgeIdSet = new Set(eIds);

    set((state) => {
      // 1. Unparent children of deleted containers/frames FIRST, converting relative -> absolute coordinates
      for (const node of Object.values(state.nodes)) {
        if (node.parentId && nodeIdSet.has(node.parentId) && !nodeIdSet.has(node.id)) {
          let absX = node.position.x;
          let absY = node.position.y;
          let currParentId: string | undefined = node.parentId;
          const seen = new Set<string>();
          while (currParentId && !seen.has(currParentId)) {
            seen.add(currParentId);
            const parent: NeuroNode | undefined = state.nodes[currParentId];
            if (!parent) break;
            absX += parent.position.x;
            absY += parent.position.y;
            currParentId = parent.parentId;
          }
          node.position = { x: absX, y: absY };
          if (node.hidden) {
            node.hidden = false;
          }
          delete node.parentId;
          delete node.extent;
        }
      }

      // 2. Delete nodes
      for (const id of nIds) {
        delete state.nodes[id];
      }

      // 3. Purge node IDs from all pages
      for (const page of Object.values(state.pages)) {
        page.nodeIds = page.nodeIds.filter((nid) => !nodeIdSet.has(nid));
      }

      // 4. Cascade delete incident edges and explicit edges
      const allEdgesToDelete = new Set(edgeIdSet);
      for (const [edgeId, edge] of Object.entries(state.edges)) {
        if (nodeIdSet.has(edge.source) || nodeIdSet.has(edge.target)) {
          allEdgesToDelete.add(edgeId);
        }
      }

      for (const eid of allEdgesToDelete) {
        delete state.edges[eid];
      }

      for (const page of Object.values(state.pages)) {
        page.edgeIds = page.edgeIds.filter((eid) => !allEdgesToDelete.has(eid));
      }

      // 5. Sanitize selection arrays and editing state
      state.selectedNodeIds = state.selectedNodeIds.filter((nid) => !nodeIdSet.has(nid));
      state.selectedEdgeIds = state.selectedEdgeIds.filter((eid) => !allEdgesToDelete.has(eid));
      if (state.editingNodeId && nodeIdSet.has(state.editingNodeId)) {
        state.editingNodeId = null;
        state.editingInitialValue = null;
      }
      if (
        (state.focusedMindMapId && nodeIdSet.has(state.focusedMindMapId)) ||
        (state.focusedMindMapPath[0] && nodeIdSet.has(state.focusedMindMapPath[0]))
      ) {
        state.focusedMindMapId = null;
        state.focusedMindMapPath = [];
      }
      if (
        state.activeMindMapSelection?.mindmapPath[0] &&
        nodeIdSet.has(state.activeMindMapSelection.mindmapPath[0])
      ) {
        state.activeMindMapSelection = null;
      }
      if (
        state.focusedNestedDiagramTarget?.mindmapPath[0] &&
        nodeIdSet.has(state.focusedNestedDiagramTarget.mindmapPath[0])
      ) {
        state.focusedNestedDiagramTarget = null;
      }

      // 6. Continuous Auto Layout (same transaction => same Undo step), then timestamps
      relayoutActivePageIfContinuous(state);
      const page = state.pages[state.activePageId];
      if (page) {
        page.updatedAt = Date.now();
      }
      state.project.updatedAt = Date.now();
    });
  },

  setNodeLocked: (nodeId: string, locked: boolean) => {
    set((state) => {
      const node = state.nodes[nodeId];
      if (node) {
        node.locked = locked;
        if (node.data) {
          node.data.locked = locked;
        }
        const page = state.pages[state.activePageId];
        if (page) page.updatedAt = Date.now();
        state.project.updatedAt = Date.now();
      }
    });
  },

  batchSetNodeLocked: (ids: string[], locked: boolean) => {
    if (!ids || ids.length === 0) return;
    set((state) => {
      for (const id of ids) {
        const node = state.nodes[id];
        if (node) {
          node.locked = locked;
          if (node.data) {
            node.data.locked = locked;
          }
        }
      }
      const page = state.pages[state.activePageId];
      if (page) page.updatedAt = Date.now();
      state.project.updatedAt = Date.now();
    });
  },

  /**
   * One-shot Page Auto Layout using the Page's persisted settings (direction, spacing, floating, routing,
   * line jump). An explicit `direction` (legacy 'TB' | 'LR' | 'DOWN' | 'RIGHT' ...) overrides the Page's
   * direction for this run only. One Undo step.
   */
  autoLayoutPage: (direction?: string) => {
    const page = get().pages[get().activePageId];
    if (!page || page.nodeIds.length === 0) return;
    const override = direction ? ELK_TO_ORIENTATION[normalizeDirection(direction)] : undefined;
    set((state) => {
      relayoutPageInDraft(state, state.activePageId, override);
      state.project.updatedAt = Date.now();
    });
  },

  previewPageObjectsLayout: (ids: readonly string[]): PageObjectsLayout | null =>
    ids.length === 0 ? null : pageObjectsLayout(get(), get().activePageId, ids),

  applyPageObjectsLayout: (layout: PageObjectsLayout) => {
    if (!get().pages[get().activePageId]) return;
    set((state) => {
      writePageObjectsLayoutInDraft(state, state.activePageId, layout);
      state.project.updatedAt = Date.now();
    });
  },

  setDefaultEdgeRoutingType: (defaultEdgeRoutingType: EdgeRoutingType) =>
    set({ defaultEdgeRoutingType }),

  handleConnectorNodeClick: (nodeId: string): string | null => {
    const currentSource = get().connectorSourceNodeId;
    if (!currentSource) {
      set({ connectorSourceNodeId: nodeId });
      return null;
    }

    if (currentSource === nodeId) {
      // Deselect if same node clicked
      set({ connectorSourceNodeId: null });
      return null;
    }

    const nodeA = get().nodes[currentSource];
    const nodeB = get().nodes[nodeId];

    let handles: { sourceHandle?: string; targetHandle?: string } = {};
    if (nodeA && nodeB) {
      handles = findOptimalHandlePair(nodeA, nodeB);
    }

    const routing = pageDefaultRouting(get());

    // Establish edge between currentSource and nodeId with optimal handles
    const edgeId = get().addEdge({
      source: currentSource,
      target: nodeId,
      sourceHandle: handles.sourceHandle,
      targetHandle: handles.targetHandle,
      type: routing,
      data: {
        routingType: routing,
      },
    });

    // Reset connector source so user can continuously connect another pair
    set({ connectorSourceNodeId: null });
    return edgeId;
  },

  resetConnector: () => set({ connectorSourceNodeId: null }),

  toggleNodeSelection: (nodeId: string) => {
    set((state) => {
      const node = state.nodes[nodeId];
      const gid = node?.groupId || node?.data?.groupId;
      const memberIds = gid
        ? Object.values(state.nodes)
            .filter((n) => n.groupId === gid || n.data?.groupId === gid)
            .map((n) => n.id)
        : [nodeId];

      const isSelected = state.selectedNodeIds.includes(nodeId);
      if (isSelected) {
        state.selectedNodeIds = state.selectedNodeIds.filter(
          (id) => !memberIds.includes(id)
        );
      } else {
        for (const mid of memberIds) {
          if (!state.selectedNodeIds.includes(mid)) {
            state.selectedNodeIds.push(mid);
          }
        }
      }
    });
  },

  bringToFront: (nodeIdOrIds: string | string[]) => {
    set((state) => {
      const ids = Array.isArray(nodeIdOrIds) ? nodeIdOrIds : [nodeIdOrIds];
      const allZ = Object.values(state.nodes).map((n) => n.zIndex || 0);
      let maxZ = allZ.length > 0 ? Math.max(...allZ) : 1;
      for (const id of ids) {
        const target = state.nodes[id];
        if (target) {
          maxZ += 1;
          target.zIndex = maxZ;
        }
      }
    });
  },

  sendToBack: (nodeIdOrIds: string | string[]) => {
    set((state) => {
      const ids = Array.isArray(nodeIdOrIds) ? nodeIdOrIds : [nodeIdOrIds];
      const allZ = Object.values(state.nodes).map((n) => n.zIndex || 0);
      let minZ = allZ.length > 0 ? Math.min(...allZ) : 1;
      for (const id of ids) {
        const target = state.nodes[id];
        if (target) {
          minZ -= 1;
          target.zIndex = minZ;
        }
      }
    });
  },

  bringForward: (nodeIdOrIds: string | string[]) => {
    stepZOrder(set, nodeIdOrIds, 1);
  },

  sendBackward: (nodeIdOrIds: string | string[]) => {
    stepZOrder(set, nodeIdOrIds, -1);
  },

  groupSelectedNodes: (_title?: string): string | null => get().groupNodes(get().selectedNodeIds),

  groupNodes: (ids: string[]): string | null => {
    if (ids.length < 2) return null;

    const groupId = `group-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    set((s) => {
      for (const nid of ids) {
        const node = s.nodes[nid];
        if (node) {
          node.groupId = groupId;
          if (node.data) {
            node.data.groupId = groupId;
          }
        }
      }
      const activePage = s.pages[s.activePageId];
      if (activePage) activePage.updatedAt = Date.now();
      s.project.updatedAt = Date.now();
    });

    return groupId;
  },

  ungroupNodes: (targetIdOrGroupId: string) => {
    set((state) => {
      let targetGroupId: string | null = null;
      // 1. Direct groupId check
      const isDirectGroupId = Object.values(state.nodes).some(
        (n) => n.groupId === targetIdOrGroupId || n.data?.groupId === targetIdOrGroupId
      );
      if (isDirectGroupId) {
        targetGroupId = targetIdOrGroupId;
      } else {
        const targetNode = state.nodes[targetIdOrGroupId];
        if (targetNode) {
          targetGroupId = targetNode.groupId || targetNode.data?.groupId || null;
        }
      }

      if (targetGroupId) {
        for (const node of Object.values(state.nodes)) {
          if (node.groupId === targetGroupId || node.data?.groupId === targetGroupId) {
            delete node.groupId;
            if (node.data) {
              delete node.data.groupId;
            }
          }
        }
        for (const page of Object.values(state.pages)) {
          if (page.groupStyles && page.groupStyles[targetGroupId]) {
            delete page.groupStyles[targetGroupId];
          }
        }
      }

      // 2. Also support legacy / container FrameNode unparenting if a FrameNode id is passed
      const frame = state.nodes[targetIdOrGroupId];
      if (frame && frame.type === 'frame') {
        for (const node of Object.values(state.nodes)) {
          if (node.parentId === targetIdOrGroupId) {
            delete node.parentId;
            delete node.extent;
          }
        }
        delete state.nodes[targetIdOrGroupId];
        const activePage = state.pages[state.activePageId];
        if (activePage) {
          activePage.nodeIds = activePage.nodeIds.filter((id) => id !== targetIdOrGroupId);
        }
        state.selectedNodeIds = state.selectedNodeIds.filter((id) => id !== targetIdOrGroupId);
      }

      const activePage = state.pages[state.activePageId];
      if (activePage) activePage.updatedAt = Date.now();
      state.project.updatedAt = Date.now();
    });
  },

  setGroupStyle: (groupId: string, style: Partial<NodeStyle> | null) => {
    if (!groupId) return;
    set((state) => {
      const activePage = state.pages[state.activePageId];
      if (!activePage) return;
      if (!activePage.groupStyles) {
        activePage.groupStyles = {};
      }
      if (style === null) {
        delete activePage.groupStyles[groupId];
      } else {
        activePage.groupStyles[groupId] = {
          ...(activePage.groupStyles[groupId] || {}),
          ...style,
        };
      }
      activePage.updatedAt = Date.now();
      state.project.updatedAt = Date.now();
    });
  },

  captureNodesInFrame: (frameId: string): string[] => {
    const capturedIds: string[] = [];
    set((state) => {
      const activePage = state.pages[state.activePageId];
      const pageNodeIds = activePage ? activePage.nodeIds : Object.keys(state.nodes);
      // Shared with every Diagram scope (`captureDiagramNodesInFrame`)
      const result = captureNodesInFrameBounds(state.nodes, frameId, pageNodeIds);
      capturedIds.push(...result.capturedIds);
      if (result.changed) {
        if (activePage) activePage.updatedAt = Date.now();
        state.project.updatedAt = Date.now();
      }
    });
    return capturedIds;
  },

  toggleFrameCollapse: (frameId: string) => {
    set((state) => {
      // Shared with every Diagram scope (`toggleDiagramFrameFold`)
      if (!toggleFrameFold(state.nodes, state.edges, frameId)) return;
      const activePage = state.pages[state.activePageId];
      if (activePage) activePage.updatedAt = Date.now();
      state.project.updatedAt = Date.now();
    });
  },

  alignSelectedNodes: (action: AlignmentActionType) => {
    get().alignNodes(get().selectedNodeIds, action);
  },

  alignNodes: (nodeIds: string[], action: AlignmentActionType) => {
    const stateSnapshot = get();
    const selectedNodes = nodeIds
      .map((id) => stateSnapshot.nodes[id])
      .filter((n): n is NeuroNode => Boolean(n));
    if (selectedNodes.length < 2) return;

    // Normalize to absolute canvas coordinates if any selected node is inside a Frame
    const absNodes: NeuroNode[] = selectedNodes.map((n) => {
      if (!n.parentId) return n;
      return {
        ...n,
        position: resolveAbsoluteNodePos(n, stateSnapshot.nodes),
      };
    });

    const updates = calculateAlignmentPositions(absNodes, action);
    const updatedIds = Object.keys(updates);
    if (updatedIds.length === 0) return;

    set((state) => {
      for (const id of updatedIds) {
        const node = state.nodes[id];
        if (!node || node.locked || node.data?.locked) continue;
        const absPos = updates[id];
        const parentAbs =
          node.parentId && state.nodes[node.parentId]
            ? resolveAbsoluteNodePos(state.nodes[node.parentId], state.nodes)
            : null;
        node.position = parentAbs
          ? { x: absPos.x - parentAbs.x, y: absPos.y - parentAbs.y }
          : absPos;
      }
      const activePage = state.pages[state.activePageId];
      if (activePage) activePage.updatedAt = Date.now();
      state.project.updatedAt = Date.now();
    });
  },
});

