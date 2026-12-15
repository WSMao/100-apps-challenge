/**
 * Creative-Neuro Store Subsystem - Diagram Container Slice
 * Path: src/store/slices/diagramSlice.ts
 */

import type { TemporalState } from 'zundo';
import type {
  DiagramDocument,
  DiagramInteractionMode,
  DiagramOrientation,
  DiagramViewport,
  EdgeRoutingType,
  DiagramFloatingLayout,
  ElkSpacingPreset,
  MermaidDiagramType,
  NeuroEdge,
  NeuroEdgeData,
  NeuroNode,
  NeuroNodeData,
  NeuroNodeType,
  NodeStyle,
  Point,
} from '../../types/index.ts';
import {
  allocateMermaidId,
  applyDiagramElkLayout,
  applyEdgeRouting,
  buildDiagramInnerNode,
  calculateAlignmentPositions,
  computeDiagramViewportForFit,
  createDefaultDiagramDocument,
  detachChildrenOfRemovedNodes,
  excludeMovedDescendants,
  findOutOfScopeDiagramNodes,
  isNodeTypeInMermaidScope,
  isToolAllowedInPureMermaidMode,
  mermaidIdPrefixFor,
  parseMermaid,
  reconcileMermaidAST,
  resolveDiagramByPath,
  resolveLastUsedToolPatch,
  serializeMermaid,
  validateFlowchartMermaidSyntax,
  type AlignmentActionType,
  type ResolvedNewNode,
} from '../../engine/index.ts';
import { clampMermaidPanelWidth } from '../../components/diagram/mermaidPanelWidth.ts';
import {
  applyFrameDropContainmentToList,
  captureNodesInFrameBounds,
  moveNodesIntoFrame,
  moveNodesOutOfFrames,
  toggleFrameFold,
} from '../../utils/frameContainment.ts';
import type { ActiveDiagramSelection, StoreGet, StoreSet } from './types.ts';
import { messages } from '../../i18n/index.ts';
import { isLocked } from '../../utils/lockRule.ts';

function normalizeDiagramPath(diagramIdOrPath: string | string[]): string[] {
  return Array.isArray(diagramIdOrPath) ? diagramIdOrPath : [diagramIdOrPath];
}

function applyDiagramDocUpdate(
  currentDoc: DiagramDocument,
  updater: (doc: DiagramDocument) => DiagramDocument,
  skipAutoMermaidSync?: boolean
): DiagramDocument {
  let nextDoc = updater(currentDoc);
  if (!nextDoc || nextDoc === currentDoc) return currentDoc;

  const structureChanged =
    nextDoc.nodes !== currentDoc.nodes ||
    nextDoc.edges !== currentDoc.edges ||
    nextDoc.diagramOrientation !== currentDoc.diagramOrientation;

  if (nextDoc.mermaidSyncEnabled && !skipAutoMermaidSync && structureChanged) {
    nextDoc = {
      ...nextDoc,
      mermaidCode: serializeMermaid(
        nextDoc.nodes,
        nextDoc.edges,
        nextDoc.diagramOrientation
      ),
    };
  }
  return nextDoc;
}

/** Gives a new in-scope object its short Mermaid ID and advances the Diagram's counter. */
function withShortMermaidId(
  doc: DiagramDocument,
  node: NeuroNode
): { node: NeuroNode; counters: Record<string, number> | undefined } {
  if (node.data.mermaidId || !isNodeTypeInMermaidScope(node.type, 'flowchart')) {
    return { node, counters: doc.mermaidIdCounters };
  }
  const { mermaidId, counters } = allocateMermaidId(
    doc.mermaidIdCounters,
    doc.nodes,
    mermaidIdPrefixFor(node.type, node.data.shapeType)
  );
  return { node: { ...node, data: { ...node.data, mermaidId } }, counters };
}

function updateDiagramAtPath(
  nodes: Record<string, NeuroNode>,
  diagramPath: string[],
  updater: (doc: DiagramDocument) => DiagramDocument,
  options?: { skipAutoMermaidSync?: boolean }
): boolean {
  if (diagramPath.length === 0) return false;
  const rootNode = nodes[diagramPath[0]];
  if (!rootNode || rootNode.type !== 'diagram') return false;

  if (diagramPath.length === 1) {
    const currentDoc = rootNode.data.diagram || createDefaultDiagramDocument();
    const nextDoc = applyDiagramDocUpdate(
      currentDoc,
      updater,
      options?.skipAutoMermaidSync
    );
    if (!nextDoc || nextDoc === currentDoc) return false;
    rootNode.data.diagram = nextDoc;
    if (nextDoc.mermaidCode !== undefined) {
      rootNode.data.mermaidCode = nextDoc.mermaidCode;
    }
    rootNode.data.diagramOrientation = nextDoc.diagramOrientation;
    return true;
  }

  const rootDoc = rootNode.data.diagram || createDefaultDiagramDocument();
  let mutated = false;

  const updateNested = (doc: DiagramDocument, depth: number): DiagramDocument => {
    const targetId = diagramPath[depth];
    const idx = doc.nodes.findIndex(
      (n) => n.id === targetId && n.type === 'diagram'
    );
    if (idx === -1) return doc;
    const target = doc.nodes[idx];
    const childDoc = target.data.diagram || createDefaultDiagramDocument();
    let nextChildDoc: DiagramDocument;
    if (depth === diagramPath.length - 1) {
      nextChildDoc = applyDiagramDocUpdate(
        childDoc,
        updater,
        options?.skipAutoMermaidSync
      );
      if (!nextChildDoc || nextChildDoc === childDoc) return doc;
    } else {
      nextChildDoc = updateNested(childDoc, depth + 1);
      if (nextChildDoc === childDoc) return doc;
    }
    mutated = true;
    const nextNodes = [...doc.nodes];
    nextNodes[idx] = {
      ...target,
      data: {
        ...target.data,
        ...(nextChildDoc.mermaidCode !== undefined
          ? { mermaidCode: nextChildDoc.mermaidCode }
          : {}),
        diagramOrientation: nextChildDoc.diagramOrientation,
        diagram: nextChildDoc,
      },
    };
    return {
      ...doc,
      nodes: nextNodes,
    };
  };

  const nextRootDoc = updateNested(rootDoc, 1);
  if (!mutated) return false;
  rootNode.data.diagram = nextRootDoc;
  return true;
}

export const createDiagramSlice = (
  set: StoreSet,
  get: StoreGet,
  getTemporal?: () => TemporalState<unknown> | undefined
) => {
  /** An object created over an expanded Frame joins it at once (same rules as a drag-in). */
  const adoptCreatedNode = (nodes: NeuroNode[], created: NeuroNode): NeuroNode[] =>
    created.parentId ? nodes : applyFrameDropContainmentToList(nodes, [created.id]);

  const updateDiagramDocument = (
    diagramIdOrPath: string | string[],
    updater: (doc: DiagramDocument) => DiagramDocument,
    options?: { recordHistory?: boolean; skipAutoMermaidSync?: boolean }
  ) => {
    const diagramPath = normalizeDiagramPath(diagramIdOrPath);
    const temporal = getTemporal?.();
    const shouldPause = options?.recordHistory === false;
    const wasTracking = temporal?.isTracking;
    if (shouldPause && wasTracking) {
      temporal?.pause();
    }

    try {
      set((state) => {
        const changed = updateDiagramAtPath(
          state.nodes,
          diagramPath,
          updater,
          { skipAutoMermaidSync: options?.skipAutoMermaidSync }
        );
        if (!changed) return;

        const page = state.pages[state.activePageId];
        if (page) {
          page.updatedAt = Date.now();
        }
        state.project.updatedAt = Date.now();
      });
    } finally {
      if (shouldPause && wasTracking) {
        temporal?.resume();
      }
    }
  };

  const isReadingMode = (diagramIdOrPath: string | string[]): boolean => {
    const path = normalizeDiagramPath(diagramIdOrPath);
    const resolved = resolveDiagramByPath(get().nodes, path);
    if (!resolved) return true;
    return resolved.doc.mode === 'reading';
  };

  /** Document-level setting that is view / UI state: never recorded in Undo, no Mermaid auto-sync. */
  const patchDocQuietly = (
    diagramIdOrPath: string | string[],
    patch: Partial<DiagramDocument>,
    skipAutoMermaidSync = true
  ) =>
    updateDiagramDocument(
      diagramIdOrPath,
      (doc) => ({ ...doc, ...patch }),
      { recordHistory: false, skipAutoMermaidSync }
    );

  /** Layout setting: patches the document, then re-runs ELK Auto Layout (no-op in Reading mode). */
  const patchDocAndRelayout = (
    diagramIdOrPath: string | string[],
    patch: Partial<DiagramDocument>
  ) => {
    if (isReadingMode(diagramIdOrPath)) return;
    updateDiagramDocument(diagramIdOrPath, (doc) => applyDiagramElkLayout({ ...doc, ...patch }));
  };

  return {
    updateDiagramDocument,

    setDiagramViewport: (
      diagramIdOrPath: string | string[],
      viewport: DiagramViewport
    ) => {
      patchDocQuietly(diagramIdOrPath, { viewport: { ...viewport } }, false);
    },

    setDiagramMode: (
      diagramIdOrPath: string | string[],
      mode: DiagramInteractionMode
    ) => {
      const path = normalizeDiagramPath(diagramIdOrPath);
      updateDiagramDocument(
        path,
        (doc) => ({
          ...doc,
          mode,
        }),
        { recordHistory: false }
      );
      if (mode === 'reading') {
        const curSel = get().activeDiagramSelection;
        if (
          curSel &&
          curSel.diagramPath.join('::') === path.join('::')
        ) {
          set({ activeDiagramSelection: null });
        }
      }
    },

    fitDiagramViewport: (
      diagramIdOrPath: string | string[],
      frameWidth: number,
      frameHeight: number
    ) => {
      updateDiagramDocument(
        diagramIdOrPath,
        (doc) => ({
          ...doc,
          viewport: computeDiagramViewportForFit(
            doc.nodes,
            frameWidth,
            frameHeight,
            24
          ),
        }),
        { recordHistory: false }
      );
    },

    setActiveDiagramSelection: (selection: ActiveDiagramSelection | null) => {
      if (!selection) {
        set({ activeDiagramSelection: null });
        return;
      }
      const hasInnerSelection =
        selection.nodeIds.length > 0 ||
        selection.edgeIds.length > 0 ||
        Boolean(selection.editingItemId);
      const isFocusModalOpen = Boolean(get().focusedDiagramId);
      if (hasInnerSelection && !isFocusModalOpen) {
        set({
          activeDiagramSelection: selection,
          activeMindMapSelection: null,
          selectedNodeIds: [],
          selectedEdgeIds: [],
        });
      } else {
        set({
          activeDiagramSelection: selection,
          activeMindMapSelection: null,
        });
      }
    },

    beginConnectorLabelEdit: (path: string[] | null, edgeId: string) => {
      if (!path) {
        set({
          selectedNodeIds: [],
          selectedEdgeIds: [edgeId],
          editingEdgeId: edgeId,
        });
        return;
      }
      if (isReadingMode(path)) return;
      get().setActiveDiagramSelection({
        diagramPath: path,
        nodeIds: [],
        edgeIds: [edgeId],
        editingItemId: null,
        editingInitialValue: null,
        editingEdgeId: edgeId,
      });
    },

    addDiagramInnerNode: (
      diagramIdOrPath: string | string[],
      nodeInput: Omit<Partial<NeuroNode>, 'data'> & {
        type?: NeuroNodeType;
        data?: Partial<NeuroNodeData>;
      }
    ): string | null => {
      if (isReadingMode(diagramIdOrPath)) return null;
      const path = normalizeDiagramPath(diagramIdOrPath);
      const resolved = resolveDiagramByPath(get().nodes, path);
      if (
        resolved?.doc.pureMermaidMode &&
        !isNodeTypeInMermaidScope(nodeInput.type || 'shape', resolved.doc.mermaidType || 'flowchart')
      ) {
        return null;
      }
      const isDark = get().themeMode === 'dark';
      const newNode = buildDiagramInnerNode(nodeInput, isDark);

      updateDiagramDocument(path, (doc) => {
        const withId = withShortMermaidId(doc, newNode);
        const nextDoc: DiagramDocument = {
          ...doc,
          nodes: adoptCreatedNode([...doc.nodes, withId.node], withId.node),
          mermaidIdCounters: withId.counters,
        };
        return nextDoc.continuousLayout ? applyDiagramElkLayout(nextDoc) : nextDoc;
      });

      // Last-Used Tool: the same single session-only value the Page records
      const lastUsed = resolveLastUsedToolPatch(nodeInput, {
        type: newNode.type,
        data: newNode.data,
      } as ResolvedNewNode);
      if (lastUsed) set(lastUsed);

      get().setActiveDiagramSelection({
        diagramPath: path,
        nodeIds: [newNode.id],
        edgeIds: [],
        editingItemId: null,
        editingInitialValue: null,
      });

      return newNode.id;
    },

    addDiagramConnectedNode: (
      diagramIdOrPath: string | string[],
      nodeInput: Omit<Partial<NeuroNode>, 'data'> & {
        type?: NeuroNodeType;
        data?: Partial<NeuroNodeData>;
      },
      edgeInput: Omit<NeuroEdge, 'id' | 'target'> & { id?: string; target?: string }
    ): { nodeId: string; edgeId: string } | null => {
      if (isReadingMode(diagramIdOrPath)) return null;
      const path = normalizeDiagramPath(diagramIdOrPath);
      const resolved = resolveDiagramByPath(get().nodes, path);
      if (
        resolved?.doc.pureMermaidMode &&
        !isNodeTypeInMermaidScope(nodeInput.type || 'shape', resolved.doc.mermaidType || 'flowchart')
      ) {
        return null;
      }
      const newNode = buildDiagramInnerNode(nodeInput, get().themeMode === 'dark');
      const edgeId =
        edgeInput.id ||
        `diag-edge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      updateDiagramDocument(path, (doc) => {
        const routing = doc.connectorRouting || get().defaultEdgeRoutingType || 'smoothstep';
        const newEdge: NeuroEdge = {
          ...edgeInput,
          id: edgeId,
          target: newNode.id,
          type: edgeInput.type || routing,
          data: {
            routingType: (edgeInput.type && edgeInput.type !== 'default' ? edgeInput.type : routing) as NeuroEdgeData['routingType'],
            jumpArc: doc.lineJumpsEnabled,
            arrowEnd: true,
            ...edgeInput.data,
          },
        };
        const withId = withShortMermaidId(doc, newNode);
        const nextDoc: DiagramDocument = {
          ...doc,
          nodes: adoptCreatedNode([...doc.nodes, withId.node], withId.node),
          edges: [...doc.edges, newEdge],
          mermaidIdCounters: withId.counters,
        };
        return nextDoc.continuousLayout ? applyDiagramElkLayout(nextDoc) : nextDoc;
      });

      get().setActiveDiagramSelection({
        diagramPath: path,
        nodeIds: [newNode.id],
        edgeIds: [],
        editingItemId: null,
        editingInitialValue: null,
      });
      return { nodeId: newNode.id, edgeId };
    },

    updateDiagramInnerNode: (
      diagramIdOrPath: string | string[],
      innerNodeId: string,
      patch: Omit<Partial<NeuroNode>, 'data'> & { data?: Partial<NeuroNodeData> },
      options?: { recordHistory?: boolean }
    ) => {
      if (isReadingMode(diagramIdOrPath)) return;
      updateDiagramDocument(
        diagramIdOrPath,
        (doc) => {
          const idx = doc.nodes.findIndex((n) => n.id === innerNodeId);
          if (idx === -1) return doc;
          const prev = doc.nodes[idx];
          const nextLocked =
            patch.locked !== undefined
              ? patch.locked
              : patch.data?.locked !== undefined
              ? patch.data.locked
              : prev.locked;
          const nextNode: NeuroNode = {
            ...prev,
            ...patch,
            locked: nextLocked,
            data: patch.data
              ? {
                  ...prev.data,
                  ...patch.data,
                  locked: nextLocked,
                }
              : prev.data,
          };
          const nextNodes = [...doc.nodes];
          nextNodes[idx] = nextNode;
          return { ...doc, nodes: nextNodes };
        },
        options
      );
    },

    batchUpdateDiagramInnerNodes: (
      diagramIdOrPath: string | string[],
      ids: string[],
      patch: Omit<Partial<NeuroNode>, 'data'> & { data?: Partial<NeuroNodeData> }
    ) => {
      if (isReadingMode(diagramIdOrPath) || ids.length === 0) return;
      const idSet = new Set(ids);
      updateDiagramDocument(diagramIdOrPath, (doc) => ({
        ...doc,
        nodes: doc.nodes.map((n) => {
          if (!idSet.has(n.id)) return n;
          const nextLocked =
            patch.locked !== undefined
              ? patch.locked
              : patch.data?.locked !== undefined
              ? patch.data.locked
              : n.locked;
          return {
            ...n,
            ...patch,
            locked: nextLocked,
            data: patch.data
              ? { ...n.data, ...patch.data, locked: nextLocked }
              : n.data,
          };
        }),
      }));
    },

    moveDiagramInnerNodes: (
      diagramIdOrPath: string | string[],
      updates: Array<{ id: string; position: Point }>
    ) => {
      if (isReadingMode(diagramIdOrPath) || updates.length === 0) return;
      const updateMap = new Map(updates.map((u) => [u.id, u.position]));
      updateDiagramDocument(diagramIdOrPath, (doc) => {
        const moved: string[] = [];
        const movedNodes = doc.nodes.map((n) => {
          const nextPos = updateMap.get(n.id);
          if (!nextPos || n.locked || n.data?.locked) return n;
          moved.push(n.id);
          return { ...n, position: { ...nextPos } };
        });
        // Frame capture / release on drop: same rules as the Page (deepest enclosing Frame by
        // center, Frame-relative position, Z-Order above the Frame, cycle prevention, auto-grow)
        return { ...doc, nodes: applyFrameDropContainmentToList(movedNodes, moved) };
      });
    },

    resizeDiagramFrame: (
      diagramIdOrPath: string | string[],
      frameId: string,
      bounds: { x: number; y: number; width: number; height: number }
    ) => {
      if (isReadingMode(diagramIdOrPath)) return;
      updateDiagramDocument(diagramIdOrPath, (doc) => {
        const nodesMap: Record<string, NeuroNode> = {};
        for (const n of doc.nodes) nodesMap[n.id] = { ...n, position: { ...n.position } };
        const frame = nodesMap[frameId];
        if (!frame || frame.type !== 'frame' || frame.locked || frame.data?.locked) return doc;
        const dx = bounds.x - frame.position.x;
        const dy = bounds.y - frame.position.y;
        frame.position = { x: bounds.x, y: bounds.y };
        frame.width = bounds.width;
        frame.height = bounds.height;
        // Children keep their place on the canvas while the origin moves (same as the Page)
        if (dx !== 0 || dy !== 0) {
          for (const n of Object.values(nodesMap)) {
            if (n.parentId === frameId) n.position = { x: n.position.x - dx, y: n.position.y - dy };
          }
        }
        // Capture newly enclosed objects / release the ones that are no longer inside
        captureNodesInFrameBounds(nodesMap, frameId);
        return { ...doc, nodes: doc.nodes.map((n) => nodesMap[n.id]) };
      });
    },

    setDiagramInnerNodesFrame: (
      diagramIdOrPath: string | string[],
      ids: string[],
      frameId: string | null
    ) => {
      if (isReadingMode(diagramIdOrPath) || ids.length === 0) return;
      updateDiagramDocument(diagramIdOrPath, (doc) => {
        const nodesMap: Record<string, NeuroNode> = {};
        for (const n of doc.nodes) nodesMap[n.id] = { ...n, position: { ...n.position } };
        const unlocked = ids.filter((id) => nodesMap[id] && !isLocked(nodesMap[id]));
        if (frameId) moveNodesIntoFrame(nodesMap, unlocked, frameId);
        else moveNodesOutOfFrames(nodesMap, unlocked);
        const nextDoc = { ...doc, nodes: doc.nodes.map((n) => nodesMap[n.id]) };
        return nextDoc.continuousLayout ? applyDiagramElkLayout(nextDoc) : nextDoc;
      });
    },

    setDiagramGroupStyle: (
      diagramIdOrPath: string | string[],
      groupId: string,
      style: Partial<NodeStyle> | null
    ) => {
      if (isReadingMode(diagramIdOrPath)) return;
      updateDiagramDocument(diagramIdOrPath, (doc) => {
        const nextStyles = { ...(doc.groupStyles ?? {}) };
        if (style === null) {
          delete nextStyles[groupId];
        } else {
          nextStyles[groupId] = { ...(nextStyles[groupId] ?? {}), ...style };
        }
        return { ...doc, groupStyles: nextStyles };
      });
    },

    toggleDiagramFrameFold: (diagramIdOrPath: string | string[], frameId: string) => {
      if (isReadingMode(diagramIdOrPath)) return;
      updateDiagramDocument(diagramIdOrPath, (doc) => {
        const nodesMap: Record<string, NeuroNode> = {};
        for (const n of doc.nodes) nodesMap[n.id] = { ...n };
        const edgesMap: Record<string, NeuroEdge> = {};
        for (const e of doc.edges) edgesMap[e.id] = { ...e };
        if (!toggleFrameFold(nodesMap, edgesMap as never, frameId)) return doc;
        return {
          ...doc,
          nodes: doc.nodes.map((n) => nodesMap[n.id]),
          edges: doc.edges.map((e) => edgesMap[e.id]),
        };
      });
    },

    addDiagramInnerEdge: (
      diagramIdOrPath: string | string[],
      edgeInput: Omit<NeuroEdge, 'id'> & { id?: string }
    ): string | null => {
      if (isReadingMode(diagramIdOrPath)) return null;
      const path = normalizeDiagramPath(diagramIdOrPath);
      const id =
        edgeInput.id ||
        `diag-edge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const newEdge: NeuroEdge = {
        ...edgeInput,
        id,
        type: edgeInput.type || 'smoothstep',
        data: {
          routingType: get().defaultEdgeRoutingType || 'smoothstep',
          arrowEnd: true,
          ...edgeInput.data,
        },
      };

      updateDiagramDocument(path, (doc) => {
        const routing = doc.connectorRouting || get().defaultEdgeRoutingType || 'smoothstep';
        const edgeWithDocDefaults: NeuroEdge = {
          ...newEdge,
          type: edgeInput.type || routing,
          data: {
            routingType: routing,
            jumpArc: doc.lineJumpsEnabled,
            arrowEnd: true,
            ...edgeInput.data,
          },
        };
        const nextDoc: DiagramDocument = {
          ...doc,
          edges: [...doc.edges, edgeWithDocDefaults],
        };
        return nextDoc.continuousLayout ? applyDiagramElkLayout(nextDoc) : nextDoc;
      });

      get().setActiveDiagramSelection({
        diagramPath: path,
        nodeIds: [],
        edgeIds: [id],
        editingItemId: null,
        editingInitialValue: null,
      });

      return id;
    },

    updateDiagramInnerEdge: (
      diagramIdOrPath: string | string[],
      edgeId: string,
      patch: Omit<Partial<NeuroEdge>, 'data'> & { data?: Partial<NeuroEdgeData> }
    ) => {
      if (isReadingMode(diagramIdOrPath)) return;
      updateDiagramDocument(diagramIdOrPath, (doc) => {
        const idx = doc.edges.findIndex((e) => e.id === edgeId);
        if (idx === -1) return doc;
        const prev = doc.edges[idx];
        const nextEdges = [...doc.edges];
        nextEdges[idx] = {
          ...prev,
          ...patch,
          data: patch.data ? { ...prev.data, ...patch.data } : prev.data,
        };
        return { ...doc, edges: nextEdges };
      });
    },

    deleteDiagramSelection: (
      diagramIdOrPath: string | string[],
      selection?: { nodeIds?: string[]; edgeIds?: string[] }
    ) => {
      if (isReadingMode(diagramIdOrPath)) return;
      const path = normalizeDiagramPath(diagramIdOrPath);
      const curSel = get().activeDiagramSelection;
      const targetNodeIds =
        selection?.nodeIds ??
        (curSel?.diagramPath.join('::') === path.join('::') ? curSel.nodeIds : []);
      const targetEdgeIds =
        selection?.edgeIds ??
        (curSel?.diagramPath.join('::') === path.join('::') ? curSel.edgeIds : []);

      if (targetNodeIds.length === 0 && targetEdgeIds.length === 0) return;

      const nodeIdSet = new Set(targetNodeIds);
      const edgeIdSet = new Set(targetEdgeIds);

      updateDiagramDocument(path, (doc) => {
        const nextDoc: DiagramDocument = {
          ...doc,
          nodes: detachChildrenOfRemovedNodes(doc.nodes, nodeIdSet).filter(
            (n) => !nodeIdSet.has(n.id)
          ),
          edges: doc.edges.filter(
            (e) =>
              !edgeIdSet.has(e.id) &&
              !nodeIdSet.has(e.source) &&
              !nodeIdSet.has(e.target)
          ),
        };
        return nextDoc.continuousLayout ? applyDiagramElkLayout(nextDoc) : nextDoc;
      });

      if (curSel && curSel.diagramPath.join('::') === path.join('::')) {
        set({
          activeDiagramSelection: {
            ...curSel,
            nodeIds: curSel.nodeIds.filter((id) => !nodeIdSet.has(id)),
            edgeIds: curSel.edgeIds.filter((id) => !edgeIdSet.has(id)),
            editingItemId:
              curSel.editingItemId && nodeIdSet.has(curSel.editingItemId)
                ? null
                : curSel.editingItemId,
          },
        });
      }
    },

    toggleDiagramInnerLock: (
      diagramIdOrPath: string | string[],
      nodeIds: string[]
    ) => {
      if (isReadingMode(diagramIdOrPath) || nodeIds.length === 0) return;
      const idSet = new Set(nodeIds);
      updateDiagramDocument(diagramIdOrPath, (doc) => {
        const targets = doc.nodes.filter((n) => idSet.has(n.id));
        if (targets.length === 0) return doc;
        const allLocked = targets.every((n) => Boolean(n.locked || n.data?.locked));
        const nextLocked = !allLocked;
        return {
          ...doc,
          nodes: doc.nodes.map((n) =>
            idSet.has(n.id)
              ? {
                  ...n,
                  locked: nextLocked,
                  data: { ...n.data, locked: nextLocked },
                }
              : n
          ),
        };
      });
    },

    groupDiagramInnerNodes: (
      diagramIdOrPath: string | string[],
      nodeIds: string[]
    ): string | null => {
      if (isReadingMode(diagramIdOrPath) || nodeIds.length < 2) return null;
      const groupId = `group-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const idSet = new Set(nodeIds);
      updateDiagramDocument(diagramIdOrPath, (doc) => ({
        ...doc,
        nodes: doc.nodes.map((n) =>
          idSet.has(n.id)
            ? {
                ...n,
                groupId,
                data: { ...n.data, groupId },
              }
            : n
        ),
      }));
      return groupId;
    },

    ungroupDiagramInnerNodes: (
      diagramIdOrPath: string | string[],
      targetIdOrGroupId: string
    ) => {
      if (isReadingMode(diagramIdOrPath)) return;
      updateDiagramDocument(diagramIdOrPath, (doc) => {
        let targetGroupId: string | null = null;
        const isDirect = doc.nodes.some(
          (n) => n.groupId === targetIdOrGroupId || n.data?.groupId === targetIdOrGroupId
        );
        if (isDirect) {
          targetGroupId = targetIdOrGroupId;
        } else {
          const target = doc.nodes.find((n) => n.id === targetIdOrGroupId);
          targetGroupId = target?.groupId || target?.data?.groupId || null;
        }
        if (!targetGroupId) return doc;
        return {
          ...doc,
          nodes: doc.nodes.map((n) => {
            if (n.groupId !== targetGroupId && n.data?.groupId !== targetGroupId) {
              return n;
            }
            const nextNode = { ...n };
            delete nextNode.groupId;
            if (nextNode.data) {
              const nextData = { ...nextNode.data };
              delete nextData.groupId;
              nextNode.data = nextData;
            }
            return nextNode;
          }),
        };
      });
    },

    alignDiagramInnerNodes: (
      diagramIdOrPath: string | string[],
      nodeIds: string[],
      action: AlignmentActionType
    ) => {
      if (isReadingMode(diagramIdOrPath) || nodeIds.length < 2) return;
      const path = normalizeDiagramPath(diagramIdOrPath);
      const resolved = resolveDiagramByPath(get().nodes, path);
      if (!resolved) return;

      const selectedNodes = nodeIds
        .map((id) => resolved.doc.nodes.find((n) => n.id === id))
        .filter((n): n is NeuroNode => Boolean(n));
      if (selectedNodes.length < 2) return;

      const updates = calculateAlignmentPositions(selectedNodes, action);
      if (Object.keys(updates).length === 0) return;

      updateDiagramDocument(path, (doc) => ({
        ...doc,
        nodes: doc.nodes.map((n) => {
          const nextPos = updates[n.id];
          if (!nextPos || n.locked || n.data?.locked) return n;
          return { ...n, position: nextPos };
        }),
      }));
    },

    toggleDiagramMermaidPanel: (diagramIdOrPath: string | string[]) => {
      updateDiagramDocument(
        diagramIdOrPath,
        (doc) => ({
          ...doc,
          mermaidPanelOpen: !doc.mermaidPanelOpen,
        }),
        { recordHistory: false, skipAutoMermaidSync: true }
      );
    },

    setDiagramMermaidPanelOpen: (
      diagramIdOrPath: string | string[],
      open: boolean
    ) => {
      patchDocQuietly(diagramIdOrPath, { mermaidPanelOpen: open });
    },

    setDiagramMermaidPanelWidth: (
      diagramIdOrPath: string | string[],
      width: number
    ) => {
      patchDocQuietly(diagramIdOrPath, { mermaidPanelWidth: clampMermaidPanelWidth(width) });
    },

    setDiagramMermaidType: (
      diagramIdOrPath: string | string[],
      mermaidType: MermaidDiagramType
    ) => {
      const path = normalizeDiagramPath(diagramIdOrPath);
      const diagramId = path[path.length - 1] || '';
      const resolved = resolveDiagramByPath(get().nodes, path);
      if (!resolved) return;

      updateDiagramDocument(
        path,
        (doc) => ({
          ...doc,
          mermaidType,
        }),
        { recordHistory: false, skipAutoMermaidSync: true }
      );

      if (get().pureMermaidPendingWarning?.diagramId === diagramId) {
        set({ pureMermaidPendingWarning: null });
      }

      if (resolved.doc.pureMermaidMode) {
        const currentTool = get().toolMode;
        if (!isToolAllowedInPureMermaidMode(currentTool, mermaidType)) {
          set({ toolMode: 'select' });
        }
      }
    },

    requestDiagramPureMermaidMode: (
      diagramIdOrPath: string | string[],
      enabled: boolean
    ): { ok: boolean; requiresConfirmation: boolean; outOfScopeNodeIds: string[] } => {
      const path = normalizeDiagramPath(diagramIdOrPath);
      const diagramId = path[path.length - 1] || '';
      const resolved = resolveDiagramByPath(get().nodes, path);
      if (!resolved) {
        return { ok: false, requiresConfirmation: false, outOfScopeNodeIds: [] };
      }

      if (!enabled) {
        updateDiagramDocument(
          path,
          (doc) => ({
            ...doc,
            pureMermaidMode: false,
          }),
          { recordHistory: false, skipAutoMermaidSync: true }
        );
        if (get().pureMermaidPendingWarning?.diagramId === diagramId) {
          set({ pureMermaidPendingWarning: null });
        }
        return { ok: true, requiresConfirmation: false, outOfScopeNodeIds: [] };
      }

      const mermaidType = resolved.doc.mermaidType || 'flowchart';
      const outOfScopeNodes = findOutOfScopeDiagramNodes(resolved.doc.nodes, mermaidType);
      const outOfScopeNodeIds = outOfScopeNodes.map((n) => n.id);

      if (outOfScopeNodeIds.length > 0) {
        set({
          pureMermaidPendingWarning: {
            diagramPath: path,
            diagramId,
            outOfScopeNodeIds,
          },
        });
        return { ok: false, requiresConfirmation: true, outOfScopeNodeIds };
      }

      updateDiagramDocument(
        path,
        (doc) => ({
          ...doc,
          pureMermaidMode: true,
        }),
        { recordHistory: false, skipAutoMermaidSync: true }
      );

      const currentTool = get().toolMode;
      if (!isToolAllowedInPureMermaidMode(currentTool, mermaidType)) {
        set({ toolMode: 'select' });
      }
      if (get().pureMermaidPendingWarning?.diagramId === diagramId) {
        set({ pureMermaidPendingWarning: null });
      }

      return { ok: true, requiresConfirmation: false, outOfScopeNodeIds: [] };
    },

    confirmDiagramPureMermaidMode: (diagramIdOrPath: string | string[]) => {
      const path = normalizeDiagramPath(diagramIdOrPath);
      const diagramId = path[path.length - 1] || '';
      const resolved = resolveDiagramByPath(get().nodes, path);
      if (!resolved) return;

      const mermaidType = resolved.doc.mermaidType || 'flowchart';
      const outOfScopeIds = new Set(
        findOutOfScopeDiagramNodes(resolved.doc.nodes, mermaidType).map((n) => n.id)
      );

      updateDiagramDocument(path, (doc) => {
        const nextNodes = doc.nodes.filter((n) => !outOfScopeIds.has(n.id));
        const nextEdges = doc.edges.filter(
          (e) => !outOfScopeIds.has(e.source) && !outOfScopeIds.has(e.target)
        );
        const nextDoc: DiagramDocument = {
          ...doc,
          nodes: nextNodes,
          edges: nextEdges,
          pureMermaidMode: true,
        };
        return nextDoc.continuousLayout ? applyDiagramElkLayout(nextDoc) : nextDoc;
      });

      const activeSel = get().activeDiagramSelection;
      if (activeSel && activeSel.diagramPath.join('/') === path.join('/')) {
        set({
          activeDiagramSelection: {
            ...activeSel,
            nodeIds: activeSel.nodeIds.filter((id) => !outOfScopeIds.has(id)),
          },
        });
      }

      const currentTool = get().toolMode;
      if (!isToolAllowedInPureMermaidMode(currentTool, mermaidType)) {
        set({ toolMode: 'select' });
      }

      if (get().pureMermaidPendingWarning?.diagramId === diagramId) {
        set({ pureMermaidPendingWarning: null });
      }
    },

    cancelDiagramPureMermaidMode: () => {
      set({ pureMermaidPendingWarning: null });
    },

    setDiagramMermaidCode: (
      diagramIdOrPath: string | string[],
      code: string
    ) => {
      patchDocQuietly(diagramIdOrPath, { mermaidCode: code });
    },

    setDiagramMermaidSyncEnabled: (
      diagramIdOrPath: string | string[],
      enabled: boolean
    ) => {
      patchDocQuietly(diagramIdOrPath, { mermaidSyncEnabled: enabled });
    },

    setDiagramMermaidFileName: (
      diagramIdOrPath: string | string[],
      fileName: string | undefined
    ) => {
      patchDocQuietly(diagramIdOrPath, { mermaidFileName: fileName });
    },

    syncDiagramMermaidToCanvas: (
      diagramIdOrPath: string | string[],
      mermaidCode?: string
    ): { ok: boolean; error?: string } => {
      const path = normalizeDiagramPath(diagramIdOrPath);
      const resolved = resolveDiagramByPath(get().nodes, path);
      if (!resolved) {
        return { ok: false, error: messages().defaults.diagramNotFound };
      }

      const sourceCode =
        mermaidCode !== undefined
          ? mermaidCode
          : resolved.doc.mermaidCode || '';
      const syntaxError = validateFlowchartMermaidSyntax(sourceCode);
      if (syntaxError) {
        return {
          ok: false,
          error: `${messages().mermaidEditor.line(syntaxError.line)} ${syntaxError.message}`,
        };
      }

      let ast;
      try {
        ast = parseMermaid(sourceCode);
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : messages().diagram.invalidSyntax,
        };
      }

      updateDiagramDocument(
        path,
        (doc) => {
          const reconciled = reconcileMermaidAST(ast, doc.nodes, false, {
            existingEdges: doc.edges,
            preserveOutOfScope: true,
          });
          const styledEdges = applyEdgeRouting(
            reconciled.edges,
            doc.connectorRouting,
            false,
            doc.lineJumpsEnabled
          );
          return {
            ...doc,
            nodes: reconciled.nodes,
            edges: styledEdges,
            diagramOrientation: ast.direction,
            mermaidCode: sourceCode,
          };
        },
        { skipAutoMermaidSync: true }
      );

      return { ok: true };
    },

    syncDiagramCanvasToMermaid: (diagramIdOrPath: string | string[]): string => {
      const path = normalizeDiagramPath(diagramIdOrPath);
      const resolved = resolveDiagramByPath(get().nodes, path);
      if (!resolved) return '';

      const code = serializeMermaid(
        resolved.doc.nodes,
        resolved.doc.edges,
        resolved.doc.diagramOrientation
      );
      updateDiagramDocument(
        path,
        (doc) => ({
          ...doc,
          mermaidCode: code,
        }),
        { recordHistory: false, skipAutoMermaidSync: true }
      );
      return code;
    },

    nudgeDiagramInnerNodes: (
      diagramIdOrPath: string | string[],
      nodeIds: string[],
      dx: number,
      dy: number
    ) => {
      if (isReadingMode(diagramIdOrPath) || nodeIds.length === 0) return;
      updateDiagramDocument(diagramIdOrPath, (doc) => {
        // A Frame carries its children: do not also move a child selected together with its Frame
        const idSet = new Set(excludeMovedDescendants(doc.nodes, nodeIds));
        return {
          ...doc,
          nodes: doc.nodes.map((n) => {
            if (!idSet.has(n.id) || n.locked || n.data?.locked) return n;
            return {
              ...n,
              position: { x: n.position.x + dx, y: n.position.y + dy },
            };
          }),
        };
      });
    },

    runDiagramAutoLayout: (diagramIdOrPath: string | string[]) => {
      if (isReadingMode(diagramIdOrPath)) return;
      updateDiagramDocument(diagramIdOrPath, (doc) => applyDiagramElkLayout(doc));
    },

    setDiagramContinuousLayout: (
      diagramIdOrPath: string | string[],
      continuousLayout: boolean
    ) => {
      if (isReadingMode(diagramIdOrPath)) return;
      updateDiagramDocument(diagramIdOrPath, (doc) => {
        const nextDoc: DiagramDocument = {
          ...doc,
          continuousLayout,
        };
        return continuousLayout ? applyDiagramElkLayout(nextDoc) : nextDoc;
      });
    },

    setDiagramFloatingLayout: (
      diagramIdOrPath: string | string[],
      floatingLayout: DiagramFloatingLayout
    ) => {
      patchDocAndRelayout(diagramIdOrPath, { floatingLayout });
    },

    setDiagramOrientation: (
      diagramIdOrPath: string | string[],
      diagramOrientation: DiagramOrientation
    ) => {
      patchDocAndRelayout(diagramIdOrPath, { diagramOrientation });
    },

    /** #95: a Frame's own Layout direction (undefined = inherit the Diagram's); re-runs Auto Layout. */
    setDiagramFrameDirection: (
      diagramIdOrPath: string | string[],
      frameId: string,
      direction: DiagramOrientation | undefined
    ) => {
      if (isReadingMode(diagramIdOrPath)) return;
      updateDiagramDocument(diagramIdOrPath, (doc) => {
        if (!doc.nodes.some((n) => n.id === frameId && n.type === 'frame')) return doc;
        return applyDiagramElkLayout({
          ...doc,
          nodes: doc.nodes.map((n) => {
            if (n.id !== frameId) return n;
            const { direction: _prev, ...rest } = n.data;
            void _prev;
            return { ...n, data: direction ? { ...rest, direction } : rest };
          }),
        });
      });
    },

    setDiagramLayoutSpacing: (
      diagramIdOrPath: string | string[],
      layoutSpacing: ElkSpacingPreset
    ) => {
      patchDocAndRelayout(diagramIdOrPath, { layoutSpacing });
    },

    setDiagramConnectorRouting: (
      diagramIdOrPath: string | string[],
      connectorRouting: EdgeRoutingType
    ) => {
      if (isReadingMode(diagramIdOrPath)) return;
      updateDiagramDocument(diagramIdOrPath, (doc) => ({
        ...doc,
        connectorRouting,
        edges: applyEdgeRouting(
          doc.edges,
          connectorRouting,
          true,
          doc.lineJumpsEnabled
        ),
      }));
    },

    setDiagramLineJumpsEnabled: (
      diagramIdOrPath: string | string[],
      lineJumpsEnabled: boolean
    ) => {
      if (isReadingMode(diagramIdOrPath)) return;
      updateDiagramDocument(diagramIdOrPath, (doc) => ({
        ...doc,
        lineJumpsEnabled,
        edges: applyEdgeRouting(
          doc.edges,
          doc.connectorRouting || 'smoothstep',
          false,
          lineJumpsEnabled
        ),
      }));
    },
  };
};
