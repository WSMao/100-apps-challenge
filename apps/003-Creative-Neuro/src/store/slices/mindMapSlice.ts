/**
 * Creative-Neuro Store Subsystem - Standalone MindMap Slice
 * Path: src/store/slices/mindMapSlice.ts
 */

import type { TemporalState } from 'zundo';
import type {
  MindMapDocument,
  MindMapInteractionMode,
  MindMapLayoutDirection,
  MindMapThemeConfig,
  MindMapViewport,
  NeuroEdge,
  NeuroEdgeData,
  NeuroNode,
  NeuroNodeData,
  NeuroNodeType,
  NodeStyle,
  Point,
  ShapeType,
} from '../../types/index.ts';
import {
  addBoundaryToMindMapDocument,
  addConnectorToMindMapDocument,
  addMindMapChildNode,
  addMindMapSiblingNode,
  addNodeToMindMapDocument,
  addSummaryToMindMapDocument,
  applyThemeToMindMapDocument,
  assignNodeToSummaryInMindMapDocument,
  commitMindMapDragDrop,
  computeMindMapViewportToCenterNode,
  deleteSelectionFromMindMapDocument,
  layoutMindMapDocument,
  nudgeInnerNodesInMindMapDocument,
  translateMindMapNodeGroup,
  commitMindMapGroupDragDrop,
  resolveMindMapByPath,
  setMainRootInMindMapDocument,
  setNodeLayoutInMindMapDocument,
  toggleNodeCollapseInMindMapDocument,
  updateBoundaryInMindMapDocument,
  updateSummarySpanInMindMapDocument,
  updateBoundarySpanInMindMapDocument,
  updateEdgeInMindMapDocument,
  updateNodeInMindMapDocument,
  alignMindMapNodesInDocument,
  type AddMindMapConnectorParams,
  type AddMindMapInnerNodeOptions,
  type MindMapDragPreview,
} from '../../engine/mindmap/mindmapDocumentEngine.ts';
import { resolveDiagramByPath } from '../../engine/diagram/diagramDocumentEngine.ts';
import {
  importMermaidIntoMindMapDocument,
  reconcileMermaidIntoMindMapDocument,
  serializeMindMapDocumentToMermaid,
} from '../../engine/mindmap/mindmapMermaidSync.ts';
import type {
  ActiveMindMapSelection,
  FocusedNestedDiagramTarget,
  StoreGet,
  StoreSet,
} from './types.ts';
import type { AlignmentActionType } from '../../engine/geometry/alignmentEngine.ts';
import { messages } from '../../i18n/index.ts';

export const createMindMapSlice = (
  set: StoreSet,
  get: StoreGet,
  getTemporal?: () => TemporalState<unknown> | undefined
) => {
  const updateMindMapDocument = (
    mindmapPath: string[],
    updater: (doc: MindMapDocument) => MindMapDocument,
    options?: { recordHistory?: boolean; skipAutoMermaidSerialize?: boolean }
  ) => {
    if (!Array.isArray(mindmapPath) || mindmapPath.length === 0) return;

    const temporal = getTemporal?.();
    const shouldPause = options?.recordHistory === false;
    const wasTracking = temporal?.isTracking;
    if (shouldPause && wasTracking) {
      temporal?.pause();
    }

    try {
      set((state) => {
        const resolved = resolveMindMapByPath(state.nodes, mindmapPath);
        if (!resolved) return;

        const nextDoc = updater(resolved.doc);
        if (!nextDoc || nextDoc === resolved.doc) return;

        let finalDoc = nextDoc;
        if (
          !options?.skipAutoMermaidSerialize &&
          nextDoc.mermaidSyncEnabled &&
          !nextDoc.mermaidRawMode &&
          (nextDoc.nodes !== resolved.doc.nodes ||
            nextDoc.edges !== resolved.doc.edges ||
            nextDoc.mainRootId !== resolved.doc.mainRootId)
        ) {
          finalDoc = {
            ...nextDoc,
            mermaidCode: serializeMindMapDocumentToMermaid(nextDoc),
          };
        }

        resolved.targetNode.data.mindmap = finalDoc;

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

  return {
    setFocusedMindMapId: (id: string | null, path?: string[]) =>
      set((state) => {
        const nextPath = id
          ? path && path.length > 0
            ? [...path]
            : [id]
          : [];
        state.focusedMindMapId = id;
        state.focusedMindMapPath = nextPath;
        if (!id) {
          state.focusedNestedDiagramTarget = null;
        } else if (state.activeMindMapSelection) {
          const selPath = state.activeMindMapSelection.mindmapPath;
          const samePath =
            selPath.length === nextPath.length &&
            selPath.every((seg, i) => seg === nextPath[i]);
          if (!samePath) {
            state.activeMindMapSelection = null;
          }
        }
      }),

    setActiveMindMapSelection: (selection: ActiveMindMapSelection | null) => {
      const hasInnerItems = Boolean(
        selection &&
          (selection.nodeIds.length > 0 ||
            selection.edgeIds.length > 0 ||
            selection.summaryIds.length > 0 ||
            selection.boundaryIds.length > 0 ||
            Boolean(selection.editingItemId))
      );
      if (hasInnerItems && !get().focusedMindMapId) {
        set({
          activeMindMapSelection: selection,
          selectedNodeIds: [],
          selectedEdgeIds: [],
        });
      } else {
        set({ activeMindMapSelection: selection });
      }
    },

    setFocusedNestedDiagramTarget: (target: FocusedNestedDiagramTarget | null) =>
      set({ focusedNestedDiagramTarget: target }),

    updateMindMapDocument,

    setMindMapMode: (mindmapPath: string[], mode: MindMapInteractionMode) => {
      updateMindMapDocument(
        mindmapPath,
        (doc) => {
          if (doc.mode === mode) return doc;
          return { ...doc, mode };
        },
        { recordHistory: false }
      );
      if (mode === 'reading') {
        const currentSel = get().activeMindMapSelection;
        if (
          currentSel &&
          currentSel.mindmapPath.join('::') === mindmapPath.join('::')
        ) {
          set({ activeMindMapSelection: null });
        }
      }
    },

    setMindMapViewport: (mindmapPath: string[], viewport: MindMapViewport) => {
      updateMindMapDocument(
        mindmapPath,
        (doc) => ({
          ...doc,
          viewport: {
            x: Number.isFinite(viewport.x) ? viewport.x : doc.viewport.x,
            y: Number.isFinite(viewport.y) ? viewport.y : doc.viewport.y,
            zoom: Number.isFinite(viewport.zoom)
              ? Math.max(0.15, Math.min(2.5, viewport.zoom))
              : doc.viewport.zoom,
          },
        }),
        { recordHistory: false }
      );
    },

    addMindMapInnerNode: (
      mindmapPath: string[],
      options: AddMindMapInnerNodeOptions
    ): string | null => {
      let createdId: string | null = null;
      const isDark = get().themeMode === 'dark';
      updateMindMapDocument(mindmapPath, (doc) => {
        const res = addNodeToMindMapDocument(doc, { isDark, ...options });
        createdId = res.nodeId;
        return res.doc;
      });
      return createdId;
    },

    addMindMapConnector: (
      mindmapPath: string[],
      params: AddMindMapConnectorParams
    ): string | null => {
      let createdEdgeId: string | null = null;
      updateMindMapDocument(mindmapPath, (doc) => {
        const res = addConnectorToMindMapDocument(doc, params);
        if (!res) return doc;
        createdEdgeId = res.edgeId;
        return res.doc;
      });
      return createdEdgeId;
    },

    updateMindMapInnerNode: (
      mindmapPath: string[],
      nodeId: string,
      patch: Omit<Partial<NeuroNode>, 'data'> & { data?: Partial<NeuroNodeData> },
      options?: { recordHistory?: boolean }
    ) => {
      updateMindMapDocument(
        mindmapPath,
        (doc) => updateNodeInMindMapDocument(doc, nodeId, patch),
        options
      );
    },

    setMindMapTitle: (mindmapPath: string[], title: string) => {
      if (mindmapPath.length === 0) return;
      const id = mindmapPath[mindmapPath.length - 1];
      const patch = { data: { title, label: title } };
      if (mindmapPath.length === 1) {
        get().updateNodeData(id, patch.data);
        return;
      }
      // The parent is either a Diagram document (MindMap hosted in a Diagram) or a MindMap.
      const parentPath = mindmapPath.slice(0, -1);
      if (resolveDiagramByPath(get().nodes, parentPath)) {
        get().updateDiagramInnerNode(parentPath, id, patch);
      } else {
        get().updateMindMapInnerNode(parentPath, id, patch);
      }
    },

    alignMindMapNodes: (
      mindmapPath: string[],
      nodeIds: string[],
      action: AlignmentActionType
    ) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        alignMindMapNodesInDocument(doc, nodeIds, action)
      );
    },

    updateMindMapInnerEdge: (
      mindmapPath: string[],
      edgeId: string,
      patch: Omit<Partial<NeuroEdge>, 'data'> & { data?: Partial<NeuroEdgeData> }
    ) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        updateEdgeInMindMapDocument(doc, edgeId, patch)
      );
    },

    deleteMindMapSelection: (
      mindmapPath: string[],
      selection: {
        nodeIds?: string[];
        edgeIds?: string[];
        summaryIds?: string[];
        boundaryIds?: string[];
        deleteSubtree?: boolean;
      }
    ) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        deleteSelectionFromMindMapDocument(doc, selection)
      );
      const curSel = get().activeMindMapSelection;
      if (
        curSel &&
        curSel.mindmapPath.join('::') === mindmapPath.join('::')
      ) {
        const rmNodes = new Set(selection.nodeIds || []);
        const rmEdges = new Set(selection.edgeIds || []);
        const rmSum = new Set(selection.summaryIds || []);
        const rmBnd = new Set(selection.boundaryIds || []);
        set({
          activeMindMapSelection: {
            ...curSel,
            nodeIds: curSel.nodeIds.filter((id) => !rmNodes.has(id)),
            edgeIds: curSel.edgeIds.filter((id) => !rmEdges.has(id)),
            summaryIds: curSel.summaryIds.filter((id) => !rmSum.has(id)),
            boundaryIds: curSel.boundaryIds.filter((id) => !rmBnd.has(id)),
            editingItemId:
              curSel.editingItemId && rmNodes.has(curSel.editingItemId)
                ? null
                : curSel.editingItemId,
          },
        });
      }
    },

    addMindMapChild: (
      mindmapPath: string[],
      parentId: string,
      labelOrOptions?:
        | string
        | {
            label?: string;
            type?: NeuroNodeType;
            shapeType?: ShapeType;
            width?: number;
            height?: number;
            data?: Partial<NeuroNodeData>;
          }
    ): string | null => {
      let createdId: string | null = null;
      const isDark = get().themeMode === 'dark';
      const childOptions =
        typeof labelOrOptions === 'string'
          ? { label: labelOrOptions, isDark }
          : { ...(labelOrOptions || {}), isDark };
      updateMindMapDocument(mindmapPath, (doc) => {
        const res = addMindMapChildNode(doc, parentId, childOptions);
        createdId = res.nodeId;
        return res.doc;
      });
      return createdId;
    },

    addMindMapSibling: (
      mindmapPath: string[],
      nodeId: string,
      label?: string
    ): string | null => {
      let createdId: string | null = null;
      const isDark = get().themeMode === 'dark';
      updateMindMapDocument(mindmapPath, (doc) => {
        const res = addMindMapSiblingNode(doc, nodeId, { label, isDark });
        createdId = res.nodeId;
        return res.doc;
      });
      return createdId;
    },

    setMindMapAutoLayout: (mindmapPath: string[], enabled: boolean) => {
      updateMindMapDocument(mindmapPath, (doc) => {
        const nextDoc = { ...doc, autoLayout: enabled };
        return enabled ? layoutMindMapDocument(nextDoc, { force: true }) : nextDoc;
      });
    },

    setMindMapNodeLayout: (
      mindmapPath: string[],
      nodeId: string,
      layout: MindMapLayoutDirection
    ) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        setNodeLayoutInMindMapDocument(doc, nodeId, layout)
      );
    },

    toggleMindMapNodeCollapse: (mindmapPath: string[], nodeId: string) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        toggleNodeCollapseInMindMapDocument(doc, nodeId)
      );
    },

    nudgeMindMapInnerNodes: (
      mindmapPath: string[],
      nodeIds: string[],
      dx: number,
      dy: number
    ) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        nudgeInnerNodesInMindMapDocument(doc, nodeIds, dx, dy)
      );
    },

    moveMindMapNodeGroup: (
      mindmapPath: string[],
      nodeIds: string[],
      dx: number,
      dy: number
    ) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        translateMindMapNodeGroup(doc, nodeIds, dx, dy)
      );
    },

    commitMindMapGroupDragDrop: (
      mindmapPath: string[],
      nodeIds: string[],
      anchorId: string,
      preview: MindMapDragPreview,
      dx: number,
      dy: number
    ) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        commitMindMapGroupDragDrop(doc, nodeIds, anchorId, preview, dx, dy)
      );
    },

    commitMindMapNodeDragDrop: (
      mindmapPath: string[],
      nodeId: string,
      preview: MindMapDragPreview,
      finalPosition?: Point
    ) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        commitMindMapDragDrop(doc, nodeId, preview, finalPosition)
      );
    },

    setMindMapMainRoot: (mindmapPath: string[], rootId: string) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        setMainRootInMindMapDocument(doc, rootId)
      );
    },

    focusMainRootInMindMap: (
      mindmapPath: string[],
      frameWidth: number,
      frameHeight: number
    ) => {
      const resolved = resolveMindMapByPath(get().nodes, mindmapPath);
      if (!resolved) return;
      const { doc } = resolved;
      const mainId =
        doc.mainRootId ||
        doc.nodes.find((n) => n.data.isMainRoot || n.data.isMindMapRoot)?.id;
      if (!mainId) return;

      const centered = computeMindMapViewportToCenterNode(
        doc.nodes,
        mainId,
        frameWidth,
        frameHeight,
        doc.viewport.zoom
      );
      updateMindMapDocument(
        mindmapPath,
        (cur) => ({ ...cur, viewport: centered }),
        { recordHistory: false }
      );
      set({
        activeMindMapSelection: {
          mindmapPath: [...mindmapPath],
          nodeIds: [mainId],
          edgeIds: [],
          summaryIds: [],
          boundaryIds: [],
          editingItemId: null,
        },
      });
    },

    setMindMapTheme: (mindmapPath: string[], theme: MindMapThemeConfig) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        applyThemeToMindMapDocument(doc, theme)
      );
    },

    addMindMapSummary: (
      mindmapPath: string[],
      siblingIds: string[],
      label = messages().defaults.summary
    ): string | null => {
      let summaryId: string | null = null;
      updateMindMapDocument(mindmapPath, (doc) => {
        const res = addSummaryToMindMapDocument(doc, siblingIds, label);
        if (!res) return doc;
        summaryId = res.summaryId;
        return res.doc;
      });
      return summaryId;
    },

    assignNodeToMindMapSummary: (
      mindmapPath: string[],
      summaryId: string,
      nodeId: string
    ) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        assignNodeToSummaryInMindMapDocument(doc, summaryId, nodeId)
      );
    },

    addMindMapBoundary: (
      mindmapPath: string[],
      siblingIds: string[],
      title?: string
    ): string | null => {
      let boundaryId: string | null = null;
      updateMindMapDocument(mindmapPath, (doc) => {
        const res = addBoundaryToMindMapDocument(doc, siblingIds, title);
        if (!res) return doc;
        boundaryId = res.boundaryId;
        return res.doc;
      });
      return boundaryId;
    },

    updateMindMapBoundary: (
      mindmapPath: string[],
      boundaryId: string,
      patch: {
        title?: string;
        titleStyle?: import('../../types/index.ts').MindMapBoundaryTitleStyle;
        style?: Partial<NodeStyle>;
      }
    ) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        updateBoundaryInMindMapDocument(doc, boundaryId, patch)
      );
    },

    updateMindMapSummarySpan: (
      mindmapPath: string[],
      summaryId: string,
      previewRect: { x: number; y: number; width: number; height: number }
    ) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        updateSummarySpanInMindMapDocument(doc, summaryId, previewRect)
      );
    },

    updateMindMapBoundarySpan: (
      mindmapPath: string[],
      boundaryId: string,
      previewRect: { x: number; y: number; width: number; height: number }
    ) => {
      updateMindMapDocument(mindmapPath, (doc) =>
        updateBoundarySpanInMindMapDocument(doc, boundaryId, previewRect)
      );
    },

    importMermaidIntoMindMap: (
      mindmapPath: string[],
      code: string
    ): { ok: boolean; error?: string } => {
      let result: { ok: boolean; error?: string } = { ok: false, error: 'MindMap not found.' };
      updateMindMapDocument(
        mindmapPath,
        (doc) => {
          const imp = importMermaidIntoMindMapDocument(doc, code);
          result = { ok: imp.ok, error: imp.error };
          return imp.ok ? imp.doc : doc;
        },
        { skipAutoMermaidSerialize: true }
      );
      return result;
    },

    setMindMapMermaidRawTextOnly: (mindmapPath: string[], rawCode: string) => {
      updateMindMapDocument(
        mindmapPath,
        (doc) => ({
          ...doc,
          mermaidCode: rawCode,
          mermaidRawMode: true,
          mermaidSyncEnabled: false,
        }),
        { skipAutoMermaidSerialize: true }
      );
    },

    setMindMapMermaidSync: (mindmapPath: string[], enabled: boolean) => {
      updateMindMapDocument(
        mindmapPath,
        (doc) => ({
          ...doc,
          mermaidSyncEnabled: enabled,
          ...(enabled
            ? {
                mermaidRawMode: false,
                mermaidCode: serializeMindMapDocumentToMermaid(doc),
              }
            : {}),
        }),
        { recordHistory: false, skipAutoMermaidSerialize: true }
      );
    },

    syncMindMapMermaidCode: (
      mindmapPath: string[],
      code: string
    ): { ok: boolean; error?: string } => {
      let result: { ok: boolean; error?: string } = { ok: false, error: 'MindMap not found.' };
      updateMindMapDocument(
        mindmapPath,
        (doc) => {
          if (!doc.mermaidSyncEnabled) {
            result = { ok: true };
            return { ...doc, mermaidCode: code };
          }
          const rec = reconcileMermaidIntoMindMapDocument(doc, code);
          result = { ok: rec.ok, error: rec.error };
          return rec.ok ? rec.doc : doc;
        },
        { skipAutoMermaidSerialize: true }
      );
      return result;
    },
  };
};
