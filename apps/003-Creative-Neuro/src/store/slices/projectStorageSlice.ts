/**
 * Creative-Neuro Store Subsystem - Project & Storage Slice
 * Path: src/store/slices/projectStorageSlice.ts
 */

import type { TemporalState } from 'zundo';
import type {
  Project,
  Board,
  Page,
  NeuroNode,
  NeuroEdge,
  ProjectSummary,
  ProjectLocation,
} from '../../types/index.ts';
import { normalizeProjectLocation } from '../../types/index.ts';
import { createSeedProject } from '../seedData.ts';
import { normalizeProjectRecord, type ProjectDetails } from '../../types/projectRecord.ts';
import type { StoreSet, StoreGet, ProjectRecord } from './types.ts';
import { messages } from '../../i18n/index.ts';

const initialSeed = createSeedProject();

export const createProjectStorageSlice = (
  set: StoreSet,
  get: StoreGet,
  getTemporal?: () => TemporalState<unknown> | undefined
) => ({
  setProject: (
    projectOrRecord: ProjectRecord | Project,
    pages?: Record<string, Page>,
    nodes?: Record<string, NeuroNode>,
    edges?: Record<string, NeuroEdge>,
    boards?: Record<string, Board>
  ) => {
    // Explicit collections override the record's own; one normalization for every path (#130).
    const source = projectOrRecord as Partial<ProjectRecord>;
    const record = normalizeProjectRecord({
      ...source,
      pages: pages ?? source.pages,
      nodes: nodes ?? source.nodes,
      edges: edges ?? source.edges,
      boards: boards ?? source.boards,
    });
    const {
      pages: recordPages,
      nodes: recordNodes,
      edges: recordEdges,
      boards: recordBoards,
      location,
      ...project
    } = record;

    set((state) => {
      state.project = project;
      state.pages = recordPages;
      state.nodes = recordNodes;
      state.edges = recordEdges;
      state.boards = recordBoards;
      state.activePageId = project.activePageId;
      state.projectLocation = normalizeProjectLocation(location);

      // Ephemeral UI State Sanitization
      state.toolMode = 'select';
      state.lastCreatedNodeType = 'shape';
      state.lastCreatedShapeType = 'rounded';
      state.lastCreatedDiagramKind = 'flowchart';
      state.hoveredNodeId = null;
      state.hoveredGroupId = null;
      state.editingGroupId = null;
      state.selectedNodeIds = [];
      state.selectedEdgeIds = [];
      state.focusedDiagramId = null;
      state.focusedMindMapId = null;
      state.focusedMindMapPath = [];
      state.activeMindMapSelection = null;
      state.focusedNestedDiagramTarget = null;
      state.editingNodeId = null;
      state.editingInitialValue = null;
      state.isDragging = false;
    });

    const temporal = getTemporal?.();
    temporal?.clear();
  },

  createProject: (name: string = 'New Project'): string => {
    const id = `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const pageId = `page-${Date.now()}-1`;
    const boardId = `board-${Date.now()}-1`;

    const newProject: Project = {
      id,
      name,
      version: '1.0.0',
      activeBoardId: boardId,
      boardIds: [boardId],
      activePageId: pageId,
      pageIds: [pageId],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const newBoard: Board = {
      id: boardId,
      projectId: id,
      name: messages().defaults.mainBoard,
      activePageId: pageId,
      pageIds: [pageId],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const newPage: Page = {
      id: pageId,
      projectId: id,
      boardId,
      title: messages().defaults.page(1),
      name: messages().defaults.page(1),
      order: 0,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodeIds: [],
      edgeIds: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    set((s) => {
      s.project = newProject;
      s.boards = { [boardId]: newBoard };
      s.pages = { [pageId]: newPage };
      s.nodes = {};
      s.edges = {};
      s.projectLocation = { kind: 'draft' };
      s.activePageId = pageId;
      s.selectedNodeIds = [];
      s.selectedEdgeIds = [];
      s.focusedDiagramId = null;
      s.focusedMindMapId = null;
      s.focusedMindMapPath = [];
      s.activeMindMapSelection = null;
      s.focusedNestedDiagramTarget = null;

      // Update available project list
      const summary: ProjectSummary = {
        id,
        name,
        updatedAt: Date.now(),
        pageCount: 1,
      };
      s.availableProjects = [
        summary,
        ...s.availableProjects.filter((p) => p.id !== id),
      ];
    });

    const temporal = getTemporal?.();
    temporal?.clear();

    return id;
  },

  setProjectLocation: (location: ProjectLocation) => {
    set((s) => {
      s.projectLocation = normalizeProjectLocation(location);
    });
  },

  setProjectDetails: ({ name, description }: ProjectDetails) => {
    const temporalApi = getTemporal?.();
    const wasTracking = temporalApi?.isTracking ?? false;
    if (wasTracking) temporalApi!.pause();
    try {
      set((s) => {
        if (name !== undefined) s.project.name = name;
        if (description !== undefined) s.project.description = description;
      });
    } finally {
      if (wasTracking) temporalApi!.resume();
    }
  },

  switchProject: async (projectId: string): Promise<boolean> => {
    try {
      const dbMod = await import('../../db/index.ts');
      const rec = await dbMod.projectRepository.load(projectId);
      if (rec) {
        get().setProject(rec, rec.pages, rec.nodes, rec.edges, rec.boards);
        return true;
      }
    } catch {
      // ignore
    }

    // Fallback for in-memory / test environments
    if (projectId === initialSeed.project.id) {
      get().resetToSeed();
      return true;
    }
    return false;
  },

  deleteProject: async (projectId: string): Promise<boolean> => {
    // The open project would be written back by this tab's auto-save (#124). Deleting it goes
    // through the tab controller, which stops that auto-save first (#172).
    if (projectId === get().project.id) return false;
    set((s) => {
      s.availableProjects = s.availableProjects.filter((p) => p.id !== projectId);
    });
    try {
      const dbMod = await import('../../db/index.ts');
      await dbMod.deleteProjectWithAssets(projectId);
      return true;
    } catch {
      return true;
    }
  },

  refreshAvailableProjects: async (): Promise<void> => {
    try {
      const dbMod = await import('../../db/index.ts');
      const summaries: ProjectSummary[] = await dbMod.projectRepository.list();
      if (summaries.length > 0) {
        set({ availableProjects: summaries });
      }
    } catch {
      // ignore in tests
    }
  },

  resetToSeed: () => {
    const seed = createSeedProject();
    get().setProject(
      seed.project,
      seed.pages,
      seed.nodes,
      seed.edges,
      seed.boards
    );
    get().resetSelectionFilter();
  },

  undo: () => {
    if (get().isDragging) return;
    const temporalApi = getTemporal?.();
    if (temporalApi) {
      temporalApi.undo();
      const current = get();
      const wasTracking = temporalApi.isTracking;
      temporalApi.pause();
      try {
        // Sanitize ghost selections if undone node/edge disappeared
        if (
          current.selectedNodeIds.some((id) => !current.nodes[id]) ||
          current.selectedEdgeIds.some((id) => !current.edges[id]) ||
          (current.focusedMindMapId && !current.nodes[current.focusedMindMapPath[0] || current.focusedMindMapId]) ||
          (current.activeMindMapSelection && !current.nodes[current.activeMindMapSelection.mindmapPath[0]])
        ) {
          set((s) => {
            s.selectedNodeIds = s.selectedNodeIds.filter((id) => Boolean(s.nodes[id]));
            s.selectedEdgeIds = s.selectedEdgeIds.filter((id) => Boolean(s.edges[id]));
            if (s.focusedMindMapId && !s.nodes[s.focusedMindMapPath[0] || s.focusedMindMapId]) {
              s.focusedMindMapId = null;
              s.focusedMindMapPath = [];
              s.focusedNestedDiagramTarget = null;
            }
            if (s.activeMindMapSelection && !s.nodes[s.activeMindMapSelection.mindmapPath[0]]) {
              s.activeMindMapSelection = null;
            }
          });
        }
        // Fallback if active page was deleted in undo
        if (!current.pages[current.activePageId]) {
          const fallbackId = current.project.pageIds[0] || Object.keys(current.pages)[0];
          if (fallbackId) {
            set((s) => {
              s.activePageId = fallbackId;
              s.project.activePageId = fallbackId;
            });
          }
        }
      } finally {
        if (wasTracking) {
          temporalApi.resume();
        } else {
          temporalApi.pause();
        }
      }
    }
  },

  redo: () => {
    if (get().isDragging) return;
    const temporalApi = getTemporal?.();
    if (temporalApi) {
      temporalApi.redo();
      const current = get();
      const wasTracking = temporalApi.isTracking;
      temporalApi.pause();
      try {
        if (
          current.selectedNodeIds.some((id) => !current.nodes[id]) ||
          current.selectedEdgeIds.some((id) => !current.edges[id]) ||
          (current.focusedMindMapId && !current.nodes[current.focusedMindMapPath[0] || current.focusedMindMapId]) ||
          (current.activeMindMapSelection && !current.nodes[current.activeMindMapSelection.mindmapPath[0]])
        ) {
          set((s) => {
            s.selectedNodeIds = s.selectedNodeIds.filter((id) => Boolean(s.nodes[id]));
            s.selectedEdgeIds = s.selectedEdgeIds.filter((id) => Boolean(s.edges[id]));
            if (s.focusedMindMapId && !s.nodes[s.focusedMindMapPath[0] || s.focusedMindMapId]) {
              s.focusedMindMapId = null;
              s.focusedMindMapPath = [];
              s.focusedNestedDiagramTarget = null;
            }
            if (s.activeMindMapSelection && !s.nodes[s.activeMindMapSelection.mindmapPath[0]]) {
              s.activeMindMapSelection = null;
            }
          });
        }
        if (!current.pages[current.activePageId]) {
          const fallbackId = current.project.pageIds[0] || Object.keys(current.pages)[0];
          if (fallbackId) {
            set((s) => {
              s.activePageId = fallbackId;
              s.project.activePageId = fallbackId;
            });
          }
        }
      } finally {
        if (wasTracking) {
          temporalApi.resume();
        } else {
          temporalApi.pause();
        }
      }
    }
  },
});
