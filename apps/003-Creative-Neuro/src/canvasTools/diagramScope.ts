/**
 * Canvas Tools - working inside a Diagram on the current Page
 * Path: src/canvasTools/diagramScope.ts
 *
 * The Diagram tools (./tools/diagram.ts, and the Frame / Auto Layout tools built on them) find
 * their Diagram and its inner objects here, apply the Lock check with the host Diagram as the
 * enclosing scope, and make every edit through `editDiagram`, which:
 * - rejects the edit when the Diagram (or a Frame on the Page containing it) is locked,
 * - lets the edit through when the Diagram is in Reading mode (Reading mode only stops the user's
 *   own clicks; the mode is put back afterwards),
 * - keeps the user's Page and Diagram selection (the store selects what it creates),
 * - follows the Diagram's Mermaid sync toggle like a manual edit: with sync on, the Mermaid text is
 *   rewritten from the Diagram's content; with sync off, it is left alone.
 */
import type { DiagramDocument, NeuroEdge, NeuroNode } from '../types/index.ts';
import type { ProjectState } from '../store/useProjectStore.ts';
import { createDefaultDiagramDocument } from '../engine/diagram/diagramDocumentEngine.ts';
import type { ToolSchema } from './schema.ts';

/** A Frame's size when it has none stored (the manual default). */
const DEFAULT_FRAME_SIZE = { width: 400, height: 300 };
import { CanvasToolError, type CanvasToolStore } from './types.ts';
import { assertConnectorUnlocked, assertUnlocked, type LockAction, type LockScope } from './lock.ts';

export const diagramIdArgument: ToolSchema = {
  type: 'string',
  description: 'Id of the Diagram on the current Page.',
};

export interface DiagramOnPage {
  /** The Diagram object on the Page. */
  host: NeuroNode;
  doc: DiagramDocument;
  /** The Diagram's inner objects by id (positions inside a Frame are relative to it). */
  nodesById: Record<string, NeuroNode>;
}

/** The Diagram `diagramId` on the current Page; rejects the call when there is none. */
export function requireDiagram(state: ProjectState, diagramId: string): DiagramOnPage {
  const page = state.pages[state.activePageId];
  const host = state.nodes[diagramId];
  if (!host || !page?.nodeIds.includes(diagramId)) {
    throw new CanvasToolError(`no Diagram with id "${diagramId}" on the current Page`);
  }
  if (host.type !== 'diagram') {
    throw new CanvasToolError(`"${diagramId}" is a ${host.type}, not a Diagram`);
  }
  const doc = host.data.diagram ?? createDefaultDiagramDocument();
  const nodesById: Record<string, NeuroNode> = {};
  for (const node of doc.nodes) nodesById[node.id] = node;
  return { host, doc, nodesById };
}

/** The Lock scope of the Diagram itself on the Page (checked with the Frames containing it). */
export const hostScope = (state: ProjectState, diagramId: string): LockScope => ({ nodes: state.nodes, id: diagramId });

/** The inner object `id` of a Diagram; rejects the call when there is none. */
export function requireInnerNode(diagram: DiagramOnPage, id: string): NeuroNode {
  const node = diagram.nodesById[id];
  if (!node) throw new CanvasToolError(`no object with id "${id}" in the Diagram "${diagram.host.id}"`);
  return node;
}

/** `requireInnerNode` plus the Lock check: the object, its Frames, the Diagram and the Diagram's Frames. */
export function requireUnlockedInnerNode(
  state: ProjectState,
  diagram: DiagramOnPage,
  id: string,
  action: LockAction
): NeuroNode {
  const node = requireInnerNode(diagram, id);
  assertUnlocked(action, { nodes: diagram.nodesById, id }, hostScope(state, diagram.host.id));
  return node;
}

/** The Connector `id` inside a Diagram; rejects the call when there is none. */
export function requireInnerConnector(diagram: DiagramOnPage, id: string): NeuroEdge {
  const edge = diagram.doc.edges.find((e) => e.id === id);
  if (!edge) throw new CanvasToolError(`no Connector with id "${id}" in the Diagram "${diagram.host.id}"`);
  return edge;
}

/** `requireInnerConnector` plus the Lock check of both ends and of the Diagram. */
export function requireUnlockedInnerConnector(
  state: ProjectState,
  diagram: DiagramOnPage,
  id: string,
  action: LockAction
): NeuroEdge {
  const edge = requireInnerConnector(diagram, id);
  assertConnectorUnlocked(action, edge, diagram.nodesById, hostScope(state, diagram.host.id));
  return edge;
}

/**
 * Runs `edit(path)` on the Diagram `diagramId` (see the header for what it takes care of) and
 * returns its result. `edit` changes the Diagram only through the store's Diagram actions.
 */
export function editDiagram<T>(store: CanvasToolStore, diagramId: string, edit: (path: string[]) => T): T {
  const before = store.getState();
  const { doc } = requireDiagram(before, diagramId);
  assertUnlocked('change', hostScope(before, diagramId));
  const path = [diagramId];
  const selection = {
    selectedNodeIds: before.selectedNodeIds,
    selectedEdgeIds: before.selectedEdgeIds,
    activeDiagramSelection: before.activeDiagramSelection,
    activeMindMapSelection: before.activeMindMapSelection,
  };

  const reading = doc.mode === 'reading';
  if (reading) before.setDiagramMode(path, 'editing');
  let result: T;
  try {
    result = edit(path);
  } finally {
    if (reading) store.getState().setDiagramMode(path, 'reading');
  }
  if (requireDiagram(store.getState(), diagramId).doc.mermaidSyncEnabled) store.getState().syncDiagramCanvasToMermaid(path);
  store.setState(withoutRemovedIds(selection, requireDiagram(store.getState(), diagramId)));
  return result;
}

/**
 * Resizes the Frame `frameId` inside the Diagram at `path` (call inside `editDiagram`) as a manual
 * resize does: it takes in objects now inside its outline and lets go of objects now outside.
 * Omitted sizes keep the Frame's current size.
 */
export function resizeInnerFrame(
  store: CanvasToolStore,
  path: string[],
  frameId: string,
  size: { width?: number; height?: number }
): void {
  const frame = requireInnerNode(requireDiagram(store.getState(), path[0]), frameId);
  store.getState().resizeDiagramFrame(path, frameId, {
    x: frame.position.x,
    y: frame.position.y,
    width: size.width ?? frame.width ?? DEFAULT_FRAME_SIZE.width,
    height: size.height ?? frame.height ?? DEFAULT_FRAME_SIZE.height,
  });
}

/**
 * Locks the inner object `id` (call inside `editDiagram`). Do it as the last step of a change:
 * the store's own Lock guard would refuse the other changes after it.
 */
export function lockInnerNode(store: CanvasToolStore, path: string[], id: string): void {
  store.getState().updateDiagramInnerNode(path, id, { locked: true, data: { locked: true } });
}

/** The saved selection, minus inner objects of this Diagram that no longer exist. */
function withoutRemovedIds<S extends { activeDiagramSelection: ProjectState['activeDiagramSelection'] }>(
  selection: S,
  diagram: DiagramOnPage
): S {
  const inner = selection.activeDiagramSelection;
  if (!inner || inner.diagramPath.length !== 1 || inner.diagramPath[0] !== diagram.host.id) return selection;
  const edgeIds = new Set(diagram.doc.edges.map((e) => e.id));
  return {
    ...selection,
    activeDiagramSelection: {
      ...inner,
      nodeIds: inner.nodeIds.filter((id) => diagram.nodesById[id]),
      edgeIds: inner.edgeIds.filter((id) => edgeIds.has(id)),
    },
  };
}
