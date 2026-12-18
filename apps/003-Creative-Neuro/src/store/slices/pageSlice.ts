/**
 * Creative-Neuro Store Subsystem - Page & Board Slice
 * Path: src/store/slices/pageSlice.ts
 */

import type { TemporalState } from 'zundo';
import type {
  Page,
  Viewport,
  NeuroNode,
  NeuroEdge,
  DiagramOrientation,
  DiagramFloatingLayout,
  EdgeRoutingType,
  ElkSpacingPreset,
} from '../../types/index.ts';
import type { ProjectStore, StoreSet, StoreGet } from './types.ts';
import { relayoutPageInDraft } from './pageLayout.ts';
import {
  clonePageGraph,
  restorePageAssets,
  serializePageForClipboard,
  parsePageClipboardPayload,
  type PageClipboardPayload,
} from '../../utils/pageClipboard.ts';
import { db, repositoryFor, saveProjectToDb, type CreativeNeuroDB } from '../../db/index.ts';
import { messages } from '../../i18n/index.ts';

/** Patches a Page's layout settings; with `relayout` and Continuous on, the layout runs in the same Undo step. */
function patchPageLayout(
  set: StoreSet,
  pageId: string | undefined,
  patch: Partial<Page>,
  relayout: boolean
): void {
  set((state) => {
    const targetId = pageId || state.activePageId;
    const page = state.pages[targetId];
    if (!page) return;
    Object.assign(page, patch);
    if (relayout && page.continuousLayout === true) relayoutPageInDraft(state, targetId);
    page.updatedAt = Date.now();
    state.project.updatedAt = Date.now();
  });
}

function insertClonedPage(
  state: ProjectStore,
  cloned: ReturnType<typeof clonePageGraph>,
  targetBoardId: string,
  insertAfterPageId?: string
): void {
  state.pages[cloned.page.id] = cloned.page;
  Object.assign(state.nodes, cloned.nodes);
  Object.assign(state.edges, cloned.edges);

  const idx = insertAfterPageId ? state.project.pageIds.indexOf(insertAfterPageId) : -1;
  const insertAt = idx >= 0 ? idx + 1 : state.project.pageIds.length;
  state.project.pageIds.splice(insertAt, 0, cloned.page.id);

  const now = Date.now();
  state.project.pageIds.forEach((pid, orderIdx) => {
    if (state.pages[pid]) {
      state.pages[pid].order = orderIdx;
    }
  });

  const board = state.boards[targetBoardId];
  if (board && !board.pageIds.includes(cloned.page.id)) {
    const bIdx = insertAfterPageId ? board.pageIds.indexOf(insertAfterPageId) : -1;
    board.pageIds.splice(bIdx >= 0 ? bIdx + 1 : board.pageIds.length, 0, cloned.page.id);
    board.activePageId = cloned.page.id;
  }

  state.activePageId = cloned.page.id;
  state.project.activePageId = cloned.page.id;
  state.selectedNodeIds = [];
  state.selectedEdgeIds = [];
  state.focusedDiagramId = null;
  state.focusedMindMapId = null;
  state.focusedMindMapPath = [];
  state.activeMindMapSelection = null;
  state.focusedNestedDiagramTarget = null;
  state.editingNodeId = null;
  state.editingInitialValue = null;
  state.project.updatedAt = now;
}

export const createPageSlice = (
  set: StoreSet,
  get: StoreGet,
  getTemporal?: () => TemporalState<unknown> | undefined
) => ({
  addPage: (name?: string): string => {
    const id = `page-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const title = name || messages().defaults.page(get().project.pageIds.length + 1);

    set((state) => {
      const newPage: Page = {
        id,
        projectId: state.project.id,
        boardId:
          state.project.activeBoardId ||
          Object.keys(state.boards)[0] ||
          'board-1',
        title,
        name: title,
        order: state.project.pageIds.length,
        viewport: { x: 0, y: 0, zoom: 1 },
        lineJump: true,
        nodeIds: [],
        edgeIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      state.pages[id] = newPage;
      state.project.pageIds.push(id);
      state.activePageId = id;
      state.project.activePageId = id;

      const board = state.boards[newPage.boardId];
      if (board && !board.pageIds.includes(id)) {
        board.pageIds.push(id);
        board.activePageId = id;
      }

      state.selectedNodeIds = [];
      state.selectedEdgeIds = [];
      state.focusedDiagramId = null;
      state.focusedMindMapId = null;
      state.focusedMindMapPath = [];
      state.activeMindMapSelection = null;
      state.focusedNestedDiagramTarget = null;
      state.project.updatedAt = Date.now();
    });

    return id;
  },

  importPages: (
    pagesToAdd: Page[],
    nodesToAdd: Record<string, NeuroNode>,
    edgesToAdd: Record<string, NeuroEdge>
  ) => {
    if (pagesToAdd.length === 0) return;
    set((state) => {
      const boardId =
        state.project.activeBoardId ||
        Object.keys(state.boards)[0] ||
        'board-1';
      const board = state.boards[boardId];

      Object.assign(state.nodes, nodesToAdd);
      Object.assign(state.edges, edgesToAdd);

      for (const page of pagesToAdd) {
        const order = state.project.pageIds.length;
        state.pages[page.id] = {
          ...page,
          projectId: state.project.id,
          boardId,
          order,
          hidden: false,
        };
        if (!state.project.pageIds.includes(page.id)) {
          state.project.pageIds.push(page.id);
        }
        if (board && !board.pageIds.includes(page.id)) {
          board.pageIds.push(page.id);
        }
      }

      const firstImportedId = pagesToAdd[0].id;
      state.activePageId = firstImportedId;
      state.project.activePageId = firstImportedId;
      if (board) {
        board.activePageId = firstImportedId;
      }

      state.selectedNodeIds = [];
      state.selectedEdgeIds = [];
      state.focusedDiagramId = null;
      state.focusedMindMapId = null;
      state.focusedMindMapPath = [];
      state.activeMindMapSelection = null;
      state.focusedNestedDiagramTarget = null;
      state.editingNodeId = null;
      state.editingInitialValue = null;
      state.project.updatedAt = Date.now();
    });
  },

  setActivePage: (pageId: string) => {
    const temporal = getTemporal?.();
    temporal?.pause();
    try {
      set((state) => {
        if (state.pages[pageId]) {
          state.pages[pageId].hidden = false;
          state.activePageId = pageId;
          state.project.activePageId = pageId;
          state.selectedNodeIds = [];
          state.selectedEdgeIds = [];
          state.focusedDiagramId = null;
          state.focusedMindMapId = null;
          state.focusedMindMapPath = [];
          state.activeMindMapSelection = null;
          state.focusedNestedDiagramTarget = null;
          state.editingNodeId = null;
          state.editingInitialValue = null;

          const boardId = state.pages[pageId].boardId;
          if (boardId && state.boards[boardId]) {
            state.boards[boardId].activePageId = pageId;
          }
        }
      });
    } finally {
      temporal?.resume();
    }
  },

  hidePage: (pageId: string) => {
    const temporal = getTemporal?.();
    temporal?.pause();
    try {
      set((state) => {
        const page = state.pages[pageId];
        if (!page || page.hidden) return;

        const visiblePageIds = state.project.pageIds.filter(
          (id) => state.pages[id] && !state.pages[id].hidden
        );
        if (visiblePageIds.length <= 1) {
          console.warn('[ProjectStore] Cannot hide the last visible page tab.');
          return;
        }

        page.hidden = true;
        page.updatedAt = Date.now();

        if (state.activePageId === pageId) {
          const idx = visiblePageIds.indexOf(pageId);
          const remainingVisible = visiblePageIds.filter((id) => id !== pageId);
          const nextActiveId =
            remainingVisible[Math.min(idx, remainingVisible.length - 1)] ||
            remainingVisible[0];

          if (nextActiveId) {
            state.activePageId = nextActiveId;
            state.project.activePageId = nextActiveId;
            state.selectedNodeIds = [];
            state.selectedEdgeIds = [];
            state.focusedDiagramId = null;
            state.focusedMindMapId = null;
            state.focusedMindMapPath = [];
            state.activeMindMapSelection = null;
            state.focusedNestedDiagramTarget = null;
            state.editingNodeId = null;
            state.editingInitialValue = null;

            const boardId = state.pages[nextActiveId]?.boardId;
            if (boardId && state.boards[boardId]) {
              state.boards[boardId].activePageId = nextActiveId;
            }
          }
        }

        state.project.updatedAt = Date.now();
      });
    } finally {
      temporal?.resume();
    }
  },

  reopenPage: (pageId: string, activate: boolean = true) => {
    const temporal = getTemporal?.();
    temporal?.pause();
    try {
      set((state) => {
        const page = state.pages[pageId];
        if (!page) return;

        page.hidden = false;
        page.updatedAt = Date.now();

        if (activate) {
          state.activePageId = pageId;
          state.project.activePageId = pageId;
          state.selectedNodeIds = [];
          state.selectedEdgeIds = [];
          state.focusedDiagramId = null;
          state.focusedMindMapId = null;
          state.focusedMindMapPath = [];
          state.activeMindMapSelection = null;
          state.focusedNestedDiagramTarget = null;
          state.editingNodeId = null;
          state.editingInitialValue = null;

          const boardId = page.boardId;
          if (boardId && state.boards[boardId]) {
            state.boards[boardId].activePageId = pageId;
          }
        }

        state.project.updatedAt = Date.now();
      });
    } finally {
      temporal?.resume();
    }
  },

  deletePage: (pageId: string) => {
    set((state) => {
      if (state.project.pageIds.length <= 1) {
        console.warn('[ProjectStore] Cannot delete the only remaining page.');
        return;
      }

      const pageToDelete = state.pages[pageId];
      if (!pageToDelete) return;

      // Cascade delete nodes & edges attached to this page
      const deletedNodeSet = new Set(pageToDelete.nodeIds);
      for (const nodeId of pageToDelete.nodeIds) {
        delete state.nodes[nodeId];
      }
      // Defensive unparenting if any child on any page referenced deleted parent
      for (const node of Object.values(state.nodes)) {
        if (node.parentId && deletedNodeSet.has(node.parentId)) {
          delete node.parentId;
          delete node.extent;
        }
      }
      for (const edgeId of pageToDelete.edgeIds) {
        delete state.edges[edgeId];
      }

      delete state.pages[pageId];
      state.project.pageIds = state.project.pageIds.filter((p) => p !== pageId);

      if (state.activePageId === pageId) {
        const nextActiveId =
          state.project.pageIds.find(
            (id) => state.pages[id] && !state.pages[id].hidden
          ) || state.project.pageIds[0];
        if (nextActiveId && state.pages[nextActiveId]) {
          state.pages[nextActiveId].hidden = false;
          state.activePageId = nextActiveId;
          state.project.activePageId = nextActiveId;
        }
      }

      for (const board of Object.values(state.boards)) {
        board.pageIds = board.pageIds.filter((p) => p !== pageId);
        if (board.activePageId === pageId) {
          board.activePageId = state.activePageId;
        }
      }

      state.selectedNodeIds = [];
      state.selectedEdgeIds = [];
      state.focusedDiagramId = null;
      state.focusedMindMapId = null;
      state.focusedMindMapPath = [];
      state.activeMindMapSelection = null;
      state.focusedNestedDiagramTarget = null;
      state.editingNodeId = null;
      state.editingInitialValue = null;
      state.project.updatedAt = Date.now();
    });
  },

  updatePageTitle: (pageId: string, title: string) => {
    set((state) => {
      const page = state.pages[pageId];
      if (page) {
        page.title = title;
        page.name = title;
        page.updatedAt = Date.now();
        state.project.updatedAt = Date.now();
      }
    });
  },

  reorderPageTabs: (sourcePageId: string, targetPageId: string) => {
    if (!sourcePageId || !targetPageId || sourcePageId === targetPageId) return;
    const temporal = getTemporal?.();
    temporal?.pause();
    try {
      set((state) => {
        const ids = state.project.pageIds;
        const fromIdx = ids.indexOf(sourcePageId);
        const toIdx = ids.indexOf(targetPageId);
        if (fromIdx === -1 || toIdx === -1) return;

        const nextIds = [...ids];
        const [moved] = nextIds.splice(fromIdx, 1);
        nextIds.splice(toIdx, 0, moved);
        state.project.pageIds = nextIds;

        const now = Date.now();
        nextIds.forEach((pid, index) => {
          const p = state.pages[pid];
          if (p) {
            p.order = index;
            p.updatedAt = now;
          }
        });

        for (const board of Object.values(state.boards)) {
          const bFrom = board.pageIds.indexOf(sourcePageId);
          const bTo = board.pageIds.indexOf(targetPageId);
          if (bFrom !== -1 && bTo !== -1) {
            const nextBoardIds = [...board.pageIds];
            const [bMoved] = nextBoardIds.splice(bFrom, 1);
            nextBoardIds.splice(bTo, 0, bMoved);
            board.pageIds = nextBoardIds;
          }
        }

        state.project.updatedAt = now;
      });
    } finally {
      temporal?.resume();
    }
  },

  duplicatePage: (pageId: string): string | null => {
    const current = get();
    const sourcePage = current.pages[pageId];
    if (!sourcePage) return null;

    const sourceNodes = sourcePage.nodeIds
      .map((id) => current.nodes[id])
      .filter((n): n is NonNullable<typeof n> => Boolean(n));
    const sourceEdges = sourcePage.edgeIds
      .map((id) => current.edges[id])
      .filter((e): e is NonNullable<typeof e> => Boolean(e));

    const sourceTitle = sourcePage.title || sourcePage.name || messages().pages.untitled;
    const targetBoardId =
      sourcePage.boardId ||
      current.project.activeBoardId ||
      Object.keys(current.boards)[0] ||
      'board-1';

    const cloned = clonePageGraph({
      sourcePage,
      sourceNodes,
      sourceEdges,
      targetProjectId: current.project.id,
      targetBoardId,
      titleOverride: `${sourceTitle} (Copy)`,
    });

    set((state) => {
      insertClonedPage(state, cloned, targetBoardId, pageId);
    });

    return cloned.page.id;
  },

  pastePagePayload: async (
    payload: PageClipboardPayload,
    options?: { insertAfterPageId?: string; database?: CreativeNeuroDB }
  ): Promise<string | null> => {
    const current = get();
    const database = options?.database ?? db;
    const assetIdMap = await restorePageAssets(
      payload.assets,
      current.project.id,
      database
    );

    const latest = get();
    const targetBoardId =
      latest.project.activeBoardId ||
      Object.keys(latest.boards)[0] ||
      'board-1';

    const sourceNodes = Object.values(payload.nodes);
    const sourceEdges = Object.values(payload.edges);
    const cloned = clonePageGraph({
      sourcePage: payload.page,
      sourceNodes,
      sourceEdges,
      targetProjectId: latest.project.id,
      targetBoardId,
      assetIdMap,
    });

    set((state) => {
      insertClonedPage(state, cloned, targetBoardId, options?.insertAfterPageId);
    });

    return cloned.page.id;
  },

  movePageToProject: async (
    pageId: string,
    targetProjectId: string,
    database: CreativeNeuroDB = db
  ): Promise<boolean> => {
    const current = get();
    if (
      current.project.pageIds.length <= 1 ||
      !current.pages[pageId] ||
      !targetProjectId ||
      targetProjectId === current.project.id
    ) {
      return false;
    }

    const targetRecord = await repositoryFor(database).load(targetProjectId);
    if (!targetRecord) return false;

    const serialized = await serializePageForClipboard(pageId, current, database);
    if (!serialized) return false;
    const payload = parsePageClipboardPayload(serialized);
    if (!payload) return false;

    const assetIdMap = await restorePageAssets(
      payload.assets,
      targetProjectId,
      database
    );

    const targetBoardId =
      targetRecord.activeBoardId ||
      Object.keys(targetRecord.boards || {})[0] ||
      'board-1';

    const cloned = clonePageGraph({
      sourcePage: payload.page,
      sourceNodes: Object.values(payload.nodes),
      sourceEdges: Object.values(payload.edges),
      targetProjectId,
      targetBoardId,
      assetIdMap,
    });

    const now = Date.now();
    targetRecord.pages = { ...(targetRecord.pages || {}), [cloned.page.id]: cloned.page };
    targetRecord.nodes = { ...(targetRecord.nodes || {}), ...cloned.nodes };
    targetRecord.edges = { ...(targetRecord.edges || {}), ...cloned.edges };
    targetRecord.pageIds = [...(targetRecord.pageIds || []), cloned.page.id];
    cloned.page.order = targetRecord.pageIds.length - 1;

    if (targetRecord.boards?.[targetBoardId]) {
      targetRecord.boards[targetBoardId].pageIds = [
        ...(targetRecord.boards[targetBoardId].pageIds || []),
        cloned.page.id,
      ];
    }
    targetRecord.updatedAt = now;

    await repositoryFor(database).save(targetRecord);

    // Remove the moved page from the current project (preserving last-page guard)
    get().deletePage(pageId);
    await saveProjectToDb(get(), database);
    if (database === db) {
      await get().refreshAvailableProjects?.();
    }

    return true;
  },

  setPageLineJump: (enabled: boolean, pageId?: string) => {
    set((state) => {
      const targetId = pageId || state.activePageId;
      const page = state.pages[targetId];
      if (page) {
        page.lineJump = enabled;
        page.updatedAt = Date.now();
        state.project.updatedAt = Date.now();
      }
    });
  },

  togglePageLineJump: (pageId?: string) => {
    set((state) => {
      const targetId = pageId || state.activePageId;
      const page = state.pages[targetId];
      if (page) {
        const current = page.lineJump ?? true;
        page.lineJump = !current;
        page.updatedAt = Date.now();
        state.project.updatedAt = Date.now();
      }
    });
  },

  setPageLayoutDirection: (direction: DiagramOrientation, pageId?: string) => {
    patchPageLayout(set, pageId, { layoutDirection: direction }, true);
  },

  /** Turning Continuous on lays the Page out at once (same as the Diagram), as one Undo step. */
  setPageContinuousLayout: (enabled: boolean, pageId?: string) => {
    patchPageLayout(set, pageId, { continuousLayout: enabled }, enabled);
  },

  setPageFloatingLayout: (floating: DiagramFloatingLayout, pageId?: string) => {
    patchPageLayout(set, pageId, { floatingLayout: floating }, true);
  },

  setPageLayoutSpacing: (spacing: ElkSpacingPreset, pageId?: string) => {
    patchPageLayout(set, pageId, { layoutSpacing: spacing }, true);
  },

  /** Overwrites every Connector of the Page with the chosen routing (Step / Curve / Line). */
  setPageConnectorRouting: (routing: EdgeRoutingType, pageId?: string) => {
    set((state) => {
      const page = state.pages[pageId || state.activePageId];
      if (!page) return;
      const targetId = pageId || state.activePageId;
      page.connectorRouting = routing;
      for (const eid of page.edgeIds) {
        const edge = state.edges[eid];
        if (!edge) continue;
        edge.type = routing;
        edge.data = { ...edge.data, routingType: routing };
      }
      if (page.continuousLayout === true) relayoutPageInDraft(state, targetId);
      page.updatedAt = Date.now();
      state.project.updatedAt = Date.now();
    });
  },

  setViewport: (pageId: string, viewport: Viewport) => {
    set((state) => {
      const page = state.pages[pageId];
      if (page) {
        page.viewport = viewport;
        page.updatedAt = Date.now();
        state.project.updatedAt = Date.now();
      }
    });
  },
});
