/**
 * Canvas Tools - looking up a MindMap on the current Page and the topics inside it
 * Path: src/canvasTools/mindMap.ts
 *
 * Shared by every MindMap tool (topics, Floating Nodes, Summaries, Boundaries) and by the MindMap
 * section of `readCanvas`. A MindMap's topics live in its document (`data.mindmap.nodes`), not in
 * `state.nodes`; the tree is its Branch edges. Only MindMaps placed directly on the Page are
 * addressed (store path `[mindmapId]`).
 */
import type { MindMapDocument, NeuroNode } from '../types/index.ts';
import type { ProjectState } from '../store/useProjectStore.ts';
import {
  getMindMapParentId,
  getMindMapSubtreeIds,
} from '../engine/mindmap/mindmapDocumentEngine.ts';
import { CanvasToolError } from './types.ts';
import { assertUnlocked, type LockAction } from './lock.ts';
import { requirePageObject } from './pageObjects.ts';

export interface PageMindMap {
  /** The MindMap object on the Page. */
  host: NeuroNode;
  doc: MindMapDocument;
  /** The store path of this MindMap, for the `…MindMap…` store actions. */
  path: string[];
  /** The MindMap's topics by id (the scope for the Lock check). */
  topicsById: Record<string, NeuroNode>;
}

/**
 * The MindMap `mindmapId` on the current Page; rejects the call when there is none. With `action`,
 * also rejects it when the MindMap or a Frame containing it is locked.
 */
export function requireMindMap(state: ProjectState, mindmapId: string, action?: LockAction): PageMindMap {
  const host = requirePageObject(state, mindmapId);
  const doc = host.type === 'mindmap' ? host.data.mindmap : undefined;
  if (!doc) throw new CanvasToolError(`"${mindmapId}" is not a MindMap (it is a ${host.type})`);
  if (action) assertUnlocked(action, { nodes: state.nodes, id: mindmapId });
  const topicsById: Record<string, NeuroNode> = {};
  for (const node of doc.nodes) topicsById[node.id] = node;
  return { host, doc, path: [mindmapId], topicsById };
}

/** The topic `nodeId` inside `mindMap`; rejects the call when there is none. */
export function requireTopic(mindMap: PageMindMap, nodeId: string): NeuroNode {
  const topic = mindMap.topicsById[nodeId];
  if (!topic) throw new CanvasToolError(`no topic "${nodeId}" in MindMap "${mindMap.host.id}"`);
  return topic;
}

/**
 * `requireTopic` plus the shared Lock check: the topic itself and the MindMap holding it (with the
 * Frames containing the MindMap on the Page).
 */
export function requireUnlockedTopic(
  state: ProjectState,
  mindMap: PageMindMap,
  nodeId: string,
  action: LockAction
): NeuroNode {
  const topic = requireTopic(mindMap, nodeId);
  assertUnlocked(action, { nodes: mindMap.topicsById, id: nodeId }, { nodes: state.nodes, id: mindMap.host.id });
  return topic;
}

/** The topic `nodeId` hangs from on a Branch, or null for the central topic and Floating Nodes. */
export const parentTopicId = (mindMap: PageMindMap, nodeId: string): string | null =>
  getMindMapParentId(mindMap.doc, nodeId);

/** `nodeId` and every topic below it. */
export const subtreeIds = (mindMap: PageMindMap, nodeId: string): string[] => getMindMapSubtreeIds(mindMap.doc, nodeId, true);
