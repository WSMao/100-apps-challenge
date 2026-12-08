/**
 * Creative-Neuro Store Subsystem - Selection & Filter Slice
 * Path: src/store/slices/selectionSlice.ts
 */

import type { SelectionFilter } from '../../types/index.ts';
import type { ProjectStore, StoreSet, StoreGet } from './types.ts';

export function isNodeTypeSelectable(
  nodeType: string | undefined,
  selectionFilter: Partial<SelectionFilter>
): boolean {
  const rawType = nodeType === 'mindmap' ? 'diagram' : nodeType;
  const typeKey = (rawType || 'shape') as keyof SelectionFilter;
  return selectionFilter[typeKey] ?? true;
}

export const createSelectionSlice = (set: StoreSet, get: StoreGet) => ({
  setToolMode: (toolMode: ProjectStore['toolMode']) => set({ toolMode }),
  setToolFeedback: (toolFeedback: ProjectStore['toolFeedback']) => set({ toolFeedback }),

  setSelectedNodes: (selectedNodeIds: string[]) => {
    const state = get();
    const activeEditingGroupId = state.editingGroupId;
    const allStayInEditingGroup =
      Boolean(activeEditingGroupId) &&
      selectedNodeIds.length > 0 &&
      selectedNodeIds.every((id) => {
        const n = state.nodes[id];
        return (n?.groupId || n?.data?.groupId) === activeEditingGroupId;
      });

    const nextEditingGroupId = allStayInEditingGroup ? activeEditingGroupId : null;
    const expanded = new Set<string>();
    for (const id of selectedNodeIds) {
      expanded.add(id);
      const node = state.nodes[id];
      const gid = node?.groupId || node?.data?.groupId;
      if (gid && gid !== nextEditingGroupId) {
        for (const other of Object.values(state.nodes)) {
          if (other.groupId === gid || other.data?.groupId === gid) {
            expanded.add(other.id);
          }
        }
      }
    }
    const nextIds = Array.from(expanded);
    const keepMindMapSelection =
      Boolean(state.activeMindMapSelection) &&
      nextIds.length === 1 &&
      nextIds[0] === state.activeMindMapSelection?.mindmapPath[0];
    const shouldClearMindMapSelection =
      Boolean(state.activeMindMapSelection) && !keepMindMapSelection;

    const keepDiagramSelection =
      Boolean(state.activeDiagramSelection) &&
      nextIds.length === 1 &&
      nextIds[0] === state.activeDiagramSelection?.diagramPath[0];
    const shouldClearDiagramSelection =
      Boolean(state.activeDiagramSelection) && !keepDiagramSelection;

    const currentSet = new Set(state.selectedNodeIds);
    if (
      currentSet.size === expanded.size &&
      Array.from(expanded).every((id) => currentSet.has(id)) &&
      state.editingGroupId === nextEditingGroupId &&
      !shouldClearMindMapSelection &&
      !shouldClearDiagramSelection
    ) {
      return;
    }
    const nextEditingId =
      state.editingNodeId && expanded.has(state.editingNodeId)
        ? state.editingNodeId
        : null;
    set({
      selectedNodeIds: nextIds,
      editingGroupId: nextEditingGroupId,
      editingNodeId: nextEditingId,
      editingInitialValue: nextEditingId ? state.editingInitialValue : null,
      activeMindMapSelection: keepMindMapSelection ? state.activeMindMapSelection : null,
      activeDiagramSelection: keepDiagramSelection ? state.activeDiagramSelection : null,
    });
  },

  setEditingNodeId: (nodeId: string | null, initialValue: string | null = null) => {
    set({
      editingNodeId: nodeId,
      editingInitialValue: nodeId ? initialValue : null,
    });
  },

  setEditingEdgeId: (edgeId: string | null) => {
    set({ editingEdgeId: edgeId });
  },

  setSelectedEdges: (selectedEdgeIds: string[]) => {
    const state = get();
    const currentSet = new Set(state.selectedEdgeIds);
    const incomingSet = new Set(selectedEdgeIds);
    if (
      currentSet.size === incomingSet.size &&
      selectedEdgeIds.every((id) => currentSet.has(id))
    ) {
      return;
    }
    set({
      selectedEdgeIds,
      editingEdgeId:
        state.editingEdgeId && incomingSet.has(state.editingEdgeId)
          ? state.editingEdgeId
          : null,
      activeMindMapSelection: selectedEdgeIds.length > 0 ? null : state.activeMindMapSelection,
      activeDiagramSelection: selectedEdgeIds.length > 0 ? null : state.activeDiagramSelection,
    });
  },

  setFocusedDiagramId: (focusedDiagramId: string | null) =>
    set({
      focusedDiagramId,
      focusedDiagramPath: focusedDiagramId ? [focusedDiagramId] : [],
    }),

  setFocusedDiagramPath: (path: string[] | null) =>
    set(
      path && path.length > 0
        ? { focusedDiagramId: path[0], focusedDiagramPath: [...path] }
        : { focusedDiagramId: null, focusedDiagramPath: [] }
    ),

  setHoveredNodeId: (hoveredNodeId: string | null) =>
    set({ hoveredNodeId }),

  setHoveredGroupId: (hoveredGroupId: string | null) =>
    set({ hoveredGroupId }),

  setEditingGroupId: (editingGroupId: string | null) => {
    const state = get();
    if (editingGroupId === null && state.editingGroupId) {
      const prevGid = state.editingGroupId;
      const hasMemberSelected = state.selectedNodeIds.some((id) => {
        const n = state.nodes[id];
        return (n?.groupId || n?.data?.groupId) === prevGid;
      });
      if (hasMemberSelected) {
        const groupMemberIds = Object.values(state.nodes)
          .filter((n) => n.groupId === prevGid || n.data?.groupId === prevGid)
          .map((n) => n.id);
        set({
          editingGroupId: null,
          selectedNodeIds: groupMemberIds,
          editingNodeId: null,
          editingInitialValue: null,
        });
        return;
      }
    }
    set({ editingGroupId });
  },

  setAlignmentGuides: (alignmentGuides: ProjectStore['alignmentGuides']) =>
    set({ alignmentGuides }),

  clearAlignmentGuides: () =>
    set((state) => {
      if (state.alignmentGuides.length === 0) return;
      state.alignmentGuides = [];
    }),

  setLastDirection: (lastDirection: ProjectStore['lastDirection']) =>
    set({ lastDirection }),

  setThemeMode: (themeMode: ProjectStore['themeMode']) =>
    set({ themeMode }),

  setSelectionFilter: (filter: Partial<ProjectStore['selectionFilter']>) => {
    set((state) => {
      state.selectionFilter = {
        ...state.selectionFilter,
        ...filter,
      };
    });
  },

  toggleSelectionFilterItem: (key: keyof ProjectStore['selectionFilter']) => {
    set((state) => {
      state.selectionFilter[key] = !state.selectionFilter[key];
    });
  },

  resetSelectionFilter: () => {
    set((state) => {
      state.selectionFilter = {
        shape: true,
        text: true,
        edge: true,
        frame: true,
        diagram: true,
        image: true,
      };
    });
  },

  clearSelectionFilter: () => {
    set((state) => {
      state.selectionFilter = {
        shape: false,
        text: false,
        edge: false,
        frame: false,
        diagram: false,
        image: false,
      };
    });
  },
});
