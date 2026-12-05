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
import { calculateElkLayoutSync } from '../../engine/layout/elkEngine.ts';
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
} from '../../utils/frameContainment.ts';
import type { StoreSet, StoreGet } from './types.ts';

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
      const resolvedType: NeuroNodeType = nodeData.type || 'shape';
      const isLineType = resolvedType === 'line';
      const isTextType = resolvedType === 'text';
      const isFrameType = resolvedType === 'frame';
      const isImageType = resolvedType === 'image';
      const isMindMapType = resolvedType === 'mindmap';
      const isDiagramType = resolvedType === 'diagram';
      const isLegacyMindMapDiagram = isDiagramType && nodeData.data?.diagramKind === 'mindmap';
      const isLocked = Boolean(nodeData.locked ?? nodeData.data?.locked ?? false);
      const isDark = state.themeMode === 'dark';
      const defaultBg = isTextType || isImageType || isMindMapType || isDiagramType || isLineType
        ? 'transparent'
        : isFrameType
        ? isDark
          ? 'rgba(15, 23, 42, 0.55)'
          : '#ffffff'
        : '#ffffff';
      const defaultBorder = isTextType || isMindMapType || isDiagramType
        ? 'transparent'
        : isFrameType
        ? isDark
          ? '#475569'
          : '#94a3b8'
        : '#94a3b8';

      const defaultData: NeuroNodeData = {
        ...nodeData.data,
        label:
          nodeData.data?.label !== undefined
            ? nodeData.data.label
            : isTextType
            ? 'Type text here...'
            : isFrameType
            ? 'Container Frame'
            : isImageType
            ? 'Image'
            : isMindMapType
            ? 'Untitled'
            : isLineType
            ? ''
            : 'New Node',
        ...(isMindMapType
          ? {
              title: nodeData.data?.title || nodeData.data?.label || 'Untitled',
              mindmap:
                nodeData.data?.mindmap ||
                createDefaultMindMapDocument({ isDark }),
            }
          : {}),
        ...(isDiagramType && !isLegacyMindMapDiagram
          ? {
              title: nodeData.data?.title || nodeData.data?.label || 'Untitled Diagram',
              diagramMode: nodeData.data?.diagramMode ?? 'embedded',
              diagramKind: nodeData.data?.diagramKind ?? 'flowchart',
              diagramOrientation: nodeData.data?.diagramOrientation ?? 'TB',
              continuousLayout: nodeData.data?.continuousLayout ?? false,
              diagram:
                nodeData.data?.diagram ||
                createDefaultDiagramDocument({
                  diagramOrientation: nodeData.data?.diagramOrientation ?? 'TB',
                  continuousLayout: nodeData.data?.continuousLayout ?? false,
                  mermaidCode: nodeData.data?.mermaidCode,
                }),
            }
          : {}),
        ...(isLineType
          ? {
              rotation: nodeData.data?.rotation ?? 0,
              arrowStart: nodeData.data?.arrowStart ?? false,
              arrowEnd: nodeData.data?.arrowEnd ?? false,
              arrowSize: nodeData.data?.arrowSize ?? 10,
            }
          : {}),
        locked: isLocked,
        shapeType:
          nodeData.data?.shapeType ||
          (isTextType || isFrameType || isImageType || isMindMapType || isLineType
            ? undefined
            : 'rounded'),
        backgroundColor: nodeData.data?.backgroundColor || defaultBg,
        borderColor: nodeData.data?.borderColor || defaultBorder,
        borderWidth: isTextType
          ? (nodeData.data?.borderWidth ?? 0)
          : isLineType
          ? (nodeData.data?.borderWidth ?? 2)
          : (nodeData.data?.borderWidth ?? 1.5),
        color:
          nodeData.data?.color ||
          (isTextType ? undefined : isFrameType && isDark ? '#e2e8f0' : '#0f172a'),
        fontSize: nodeData.data?.fontSize || 14,
        textAlign: nodeData.data?.textAlign || 'center',
      };

      const newNode: NeuroNode = {
        id,
        type: resolvedType,
        position: nodeData.position || { x: 100, y: 100 },
        width:
          nodeData.width ||
          (isMindMapType || isDiagramType ? 520 : isFrameType ? 360 : isImageType ? 240 : 160),
        height:
          nodeData.height ||
          (isMindMapType || isDiagramType ? 340 : isFrameType ? 260 : isImageType ? 180 : isLineType ? 32 : 60),
        parentId: nodeData.parentId,
        extent: nodeData.extent,
        locked: isLocked,
        data: defaultData,
        zIndex: nodeData.zIndex ?? (isFrameType ? 0 : 1),
      };

      state.nodes[id] = newNode;

      if (
        resolvedType === 'shape' ||
        resolvedType === 'line' ||
        resolvedType === 'text' ||
        resolvedType === 'frame' ||
        resolvedType === 'diagram' ||
        resolvedType === 'mindmap' ||
        resolvedType === 'image'
      ) {
        state.lastCreatedNodeType = resolvedType;
      }

      if (resolvedType === 'shape') {
        state.lastCreatedShapeType = defaultData.shapeType || 'rounded';
      } else if (resolvedType === 'diagram') {
        const resolvedDiagramKind: 'flowchart' | 'mindmap' =
          nodeData.data?.diagramKind ||
          (nodeData.data?.mermaidCode?.trimStart().startsWith('mindmap')
            ? 'mindmap'
            : 'flowchart');
        state.lastCreatedDiagramKind = resolvedDiagramKind;
        if (!newNode.data.diagramKind) {
          newNode.data.diagramKind = resolvedDiagramKind;
        }
      }

      const page = state.pages[activePageId];
      if (page) {
        if (!page.nodeIds.includes(id)) {
          page.nodeIds.push(id);
        }
        page.updatedAt = Date.now();
      }
      state.project.updatedAt = Date.now();
    });

    return id;
  },

  spawnNodeForLastCreatedType: (centerPos: Point): string => {
    const state = get();
    const targetType = state.lastCreatedNodeType || 'shape';
    const isDark = state.themeMode === 'dark';

    let newNodeId: string;
    if (targetType === 'text') {
      newNodeId = state.addNode({
        type: 'text',
        position: { x: Math.round(centerPos.x - 100), y: Math.round(centerPos.y - 30) },
        width: 200,
        height: 60,
        locked: false,
        data: {
          label: 'Text Note',
          locked: false,
          backgroundColor: 'transparent',
          borderColor: 'transparent',
          borderWidth: 0,
          color: isDark ? '#f8fafc' : '#0f172a',
        },
      });
    } else if (targetType === 'frame') {
      newNodeId = state.addNode({
        type: 'frame',
        position: { x: Math.round(centerPos.x - 180), y: Math.round(centerPos.y - 130) },
        width: 360,
        height: 260,
        locked: false,
        data: {
          label: 'Container Group',
          title: 'Container Group',
          collapsed: false,
          direction: 'TB',
          locked: false,
        },
      });
    } else if (targetType === 'diagram') {
      const diagramKind = state.lastCreatedDiagramKind || 'flowchart';
      if (diagramKind === 'mindmap') {
        newNodeId = state.addNode(
          createMindMapDiagramPayload(
            { x: Math.round(centerPos.x - 170), y: Math.round(centerPos.y - 120) },
            isDark
          )
        );
      } else {
        newNodeId = state.addNode(
          createStandaloneDiagramPayload(
            { x: Math.round(centerPos.x - 260), y: Math.round(centerPos.y - 170) },
            isDark
          )
        );
      }
    } else if (targetType === 'mindmap') {
      newNodeId = state.addNode(
        createStandaloneMindMapPayload(
          { x: Math.round(centerPos.x - 260), y: Math.round(centerPos.y - 170) },
          isDark
        )
      );
    } else if (targetType === 'line') {
      const w = 160;
      const h = 32;
      newNodeId = state.addNode({
        type: 'line',
        position: { x: Math.round(centerPos.x - w / 2), y: Math.round(centerPos.y - h / 2) },
        width: w,
        height: h,
        locked: false,
        data: {
          label: '',
          locked: false,
          backgroundColor: 'transparent',
          borderColor: isDark ? '#475569' : '#94a3b8',
          borderWidth: 2,
          rotation: 0,
          arrowStart: false,
          arrowEnd: false,
          arrowSize: 10,
        },
      });
    } else if (targetType === 'image') {
      newNodeId = state.addNode({
        type: 'image',
        position: { x: Math.round(centerPos.x - 120), y: Math.round(centerPos.y - 90) },
        width: 240,
        height: 180,
        locked: false,
        data: {
          label: 'Image',
          locked: false,
        },
      });
    } else {
      const shapeType = state.lastCreatedShapeType || 'rounded';
      const w = shapeType === 'diamond' ? 150 : 160;
      const h = shapeType === 'diamond' ? 90 : 60;
      newNodeId = state.addNode({
        type: 'shape',
        position: { x: Math.round(centerPos.x - w / 2), y: Math.round(centerPos.y - h / 2) },
        width: w,
        height: h,
        locked: false,
        data: {
          label: 'New Idea',
          locked: false,
          shapeType,
          backgroundColor: isDark ? '#1e293b' : '#ffffff',
          borderColor: isDark ? '#475569' : '#cbd5e1',
          borderWidth: 1.5,
          color: isDark ? '#f8fafc' : '#0f172a',
        },
      });
    }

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
    const defaultRouting = get().defaultEdgeRoutingType || 'smoothstep';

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
        label: nodeData.data?.label || (isTextType ? 'Type text here...' : 'New Node'),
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

      // 6. Update timestamps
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
    const defaultRouting = get().defaultEdgeRoutingType || 'smoothstep';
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

      // 6. Timestamps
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

  autoLayoutPage: (direction = 'TB') => {
    const { activePageId, pages, nodes, edges } = get();
    const activePage = pages[activePageId];
    if (!activePage) return;

    const pageNodes = activePage.nodeIds
      .map((id) => nodes[id])
      .filter((n): n is NeuroNode => Boolean(n));
    const pageEdges = activePage.edgeIds
      .map((id) => edges[id])
      .filter((e): e is NeuroEdge => Boolean(e));

    if (pageNodes.length === 0) return;

    const result = calculateElkLayoutSync(pageNodes, pageEdges, { direction });

    set((state) => {
      for (const laidOutNode of result.nodes) {
        const target = state.nodes[laidOutNode.id];
        if (target && !target.locked && !target.data?.locked) {
          target.position = { ...laidOutNode.position };
          if (laidOutNode.width) target.width = laidOutNode.width;
          if (laidOutNode.height) target.height = laidOutNode.height;
        }
      }
      const pg = state.pages[state.activePageId];
      if (pg) {
        pg.updatedAt = Date.now();
      }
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

    const routing = get().defaultEdgeRoutingType || 'smoothstep';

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

  groupSelectedNodes: (_title?: string): string | null => {
    const state = get();
    const selectedIds = state.selectedNodeIds;
    if (selectedIds.length < 2) return null;

    const groupId = `group-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    set((s) => {
      for (const nid of selectedIds) {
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
    let changed = false;
    set((state) => {
      const frame = state.nodes[frameId];
      if (!frame || frame.type !== 'frame' || frame.data?.collapsed) return;

      const frameAbs = resolveAbsoluteNodePos(frame, state.nodes);
      const fx = frameAbs.x;
      const fy = frameAbs.y;
      const fw = frame.width || 360;
      const fh = frame.height || 260;

      const activePage = state.pages[state.activePageId];
      const pageNodeIds = activePage ? activePage.nodeIds : Object.keys(state.nodes);

      // 1. Detach existing children whose center falls outside the shrunk Frame bounds
      for (const nid of pageNodeIds) {
        if (nid === frameId) continue;
        const node = state.nodes[nid];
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
            const anc = state.nodes[ancId];
            if (!anc) break;
            if (anc.type === 'frame' && !anc.hidden && !anc.data?.collapsed) {
              const ancAbs = resolveAbsoluteNodePos(anc, state.nodes);
              const ancW = anc.width || 360;
              const ancH = anc.height || 260;
              if (
                cx >= ancAbs.x &&
                cx <= ancAbs.x + ancW &&
                cy >= ancAbs.y &&
                cy <= ancAbs.y + ancH
              ) {
                targetParent = { id: anc.id, absX: ancAbs.x, absY: ancAbs.y };
                break;
              }
            }
            ancId = anc.parentId;
          }

          if (targetParent) {
            node.parentId = targetParent.id;
            node.position = {
              x: absX - targetParent.absX,
              y: absY - targetParent.absY,
            };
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
        const node = state.nodes[nid];
        if (
          !node ||
          (node.parentId && node.parentId !== frame.parentId) ||
          node.hidden ||
          isNodeDescendantOf(frameId, nid, state.nodes)
        ) {
          continue;
        }
        const nw = node.width || 160;
        const nh = node.height || 60;
        const nodeAbs = resolveAbsoluteNodePos(node, state.nodes);
        const cx = nodeAbs.x + nw / 2;
        const cy = nodeAbs.y + nh / 2;

        if (cx >= fx && cx <= fx + fw && cy >= fy && cy <= fy + fh) {
          node.parentId = frameId;
          node.position = {
            x: nodeAbs.x - fx,
            y: nodeAbs.y - fy,
          };
          node.zIndex = Math.max(node.zIndex ?? 1, (frame.zIndex ?? 0) + 1);
          propagateDescendantZOrder(nid, state.nodes);
          capturedIds.push(nid);
          changed = true;
        }
      }

      if (changed) {
        if (activePage) activePage.updatedAt = Date.now();
        state.project.updatedAt = Date.now();
      }
    });
    return capturedIds;
  },

  toggleFrameCollapse: (frameId: string) => {
    set((state) => {
      const frame = state.nodes[frameId];
      if (!frame || frame.type !== 'frame') return;

      const nextCollapsed = !Boolean(frame.data?.collapsed);
      const affectedIdSet = new Set<string>();
      const allNodes = Object.values(state.nodes);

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
        frame.data = {
          ...frame.data,
          collapsed: false,
        };
        frame.width = restoredW;
        frame.height = restoredH;

        // Top-down restore: only unhide descendants whose ancestors are all uncollapsed
        const queue: string[] = [frameId];
        const seen = new Set<string>([frameId]);
        while (queue.length > 0) {
          const currId = queue.shift()!;
          const currNode = state.nodes[currId];
          if (!currNode || currNode.hidden || currNode.data?.collapsed) {
            continue;
          }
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

      for (const edge of Object.values(state.edges)) {
        if (affectedIdSet.has(edge.source) || affectedIdSet.has(edge.target)) {
          if (nextCollapsed) {
            (edge as any).hidden = true;
          } else {
            const src = state.nodes[edge.source];
            const tgt = state.nodes[edge.target];
            (edge as any).hidden = Boolean(src?.hidden || tgt?.hidden);
          }
        }
      }

      const activePage = state.pages[state.activePageId];
      if (activePage) activePage.updatedAt = Date.now();
      state.project.updatedAt = Date.now();
    });
  },

  alignSelectedNodes: (action: AlignmentActionType) => {
    const stateSnapshot = get();
    const selectedNodes = stateSnapshot.selectedNodeIds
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

