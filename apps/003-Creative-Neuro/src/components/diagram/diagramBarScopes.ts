/**
 * Creative-Neuro Diagram Floating Action Bar scopes
 * Path: src/components/diagram/diagramBarScopes.ts
 *
 * Binds the Page's `NodeFloatingActionBar` / `EdgeFloatingActionBar` to a Diagram document so the
 * same bars (Editing and Focus) edit only the Diagram addressed by `path`.
 */

import type { DiagramDocument, NeuroNode } from '../../types/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';
import type { NodeBarScope } from '../canvas/NodeFloatingActionBar.tsx';
import type { EdgeBarScope } from '../canvas/edges/EdgeFloatingActionBar.tsx';

const store = () => useProjectStore.getState();

export function buildDiagramNodeBarScope(
  path: string[],
  doc: DiagramDocument,
  selectedNodeIds: string[],
  zoom: number
): NodeBarScope {
  const nodesById: Record<string, NeuroNode> = {};
  for (const n of doc.nodes) nodesById[n.id] = n;
  const z = (id: string) => nodesById[id]?.zIndex ?? 1;
  const zValues = doc.nodes.map((n) => n.zIndex ?? 1);
  const maxZ = zValues.length ? Math.max(...zValues) : 1;
  const minZ = zValues.length ? Math.min(...zValues) : 1;
  const setZ = (ids: string[], next: (id: string) => number) => {
    for (const id of ids) {
      store().batchUpdateDiagramInnerNodes(path, [id], { zIndex: next(id) });
    }
  };

  return {
    nodes: nodesById,
    zoom,
    updateNodeData: (id, patch) => store().updateDiagramInnerNode(path, id, { data: patch }),
    batchUpdateNodeData: (ids, patch) =>
      store().batchUpdateDiagramInnerNodes(path, ids, { data: patch }),
    bringToFront: (ids) => setZ(ids, () => maxZ + 1),
    sendToBack: (ids) => setZ(ids, () => minZ - 1),
    bringForward: (ids) => setZ(ids, (id) => z(id) + 1),
    sendBackward: (ids) => setZ(ids, (id) => z(id) - 1),
    deleteNodes: (ids) => store().deleteDiagramSelection(path, { nodeIds: ids }),
    setNodeLocked: (id, locked) =>
      store().batchUpdateDiagramInnerNodes(path, [id], { locked, data: { locked } }),
    batchSetNodeLocked: (ids, locked) =>
      store().batchUpdateDiagramInnerNodes(path, ids, { locked, data: { locked } }),
    groupSelectedNodes: () => {
      store().groupDiagramInnerNodes(path, selectedNodeIds);
    },
    ungroupNodes: (groupId) => store().ungroupDiagramInnerNodes(path, groupId),
    alignSelectedNodes: (action) => store().alignDiagramInnerNodes(path, selectedNodeIds, action),
    setFrameLayoutDirection: (frameId, direction) =>
      store().setDiagramFrameDirection(path, frameId, direction),
    supportsGroupStyle: true,
    groupStyles: doc.groupStyles ?? {},
    setGroupStyle: (groupId, style) => store().setDiagramGroupStyle(path, groupId, style),
    imageScope: { kind: 'diagram', path },
  };
}

export function buildDiagramEdgeBarScope(
  path: string[],
  doc: DiagramDocument,
  isDark: boolean
): EdgeBarScope {
  return {
    edges: doc.edges,
    isDark,
    updateEdgeData: (ids, patch) => {
      for (const id of ids) store().updateDiagramInnerEdge(path, id, { data: patch });
    },
    deleteEdges: (ids) => store().deleteDiagramSelection(path, { edgeIds: ids }),
  };
}
