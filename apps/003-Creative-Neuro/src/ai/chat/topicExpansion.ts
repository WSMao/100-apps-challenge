/**
 * AI chat - expanding a MindMap topic (#280, spec #251)
 * Path: src/ai/chat/topicExpansion.ts
 *
 * The right-click "AI expand" on a MindMap topic prefills a request in the chat input; when it is
 * sent, `topicExpansionContext` describes the topic (its id, the path from the central topic, its
 * siblings and existing children) for the model only. Only MindMaps placed directly on the Page
 * are offered: the canvas tools cannot reach a MindMap nested in a Diagram or MindMap.
 */
import type { ProjectState } from '../../store/useProjectStore.ts';
import type { MindMapDocument } from '../../types/index.ts';
import { findLockReason } from '../../canvasTools/lock.ts';
import { objectName } from '../../canvasTools/objectName.ts';
import { getMindMapChildrenIds, getMindMapParentId } from '../../engine/mindmap/mindmapDocumentEngine.ts';

/** The topic to expand: `nodeId` inside the MindMap `mindmapId` on the current Page. */
export interface TopicExpansionTarget {
  mindmapId: string;
  nodeId: string;
}

/** enabled; locked (the topic, the MindMap or a Frame holding it is locked); unsupported (not reachable by the AI). */
export type TopicExpansionAvailability = 'enabled' | 'locked' | 'unsupported';

type PageState = Pick<ProjectState, 'nodes' | 'pages' | 'activePageId'>;

function pageMindMap(state: PageState, mindmapId: string): MindMapDocument | undefined {
  const host = state.nodes[mindmapId];
  if (!host || host.type !== 'mindmap') return undefined;
  if (!state.pages[state.activePageId]?.nodeIds.includes(mindmapId)) return undefined;
  return host.data.mindmap;
}

export function topicExpansionAvailability(
  state: PageState,
  mindmapPath: readonly string[],
  nodeId: string
): TopicExpansionAvailability {
  if (mindmapPath.length !== 1) return 'unsupported';
  const [mindmapId] = mindmapPath;
  const doc = pageMindMap(state, mindmapId);
  if (!doc) return 'unsupported';
  const topicsById = Object.fromEntries(doc.nodes.map((node) => [node.id, node]));
  if (!topicsById[nodeId]) return 'unsupported';
  const lock = findLockReason({ nodes: topicsById, id: nodeId }, { nodes: state.nodes, id: mindmapId });
  return lock ? 'locked' : 'enabled';
}

/** The text a topic shows. */
export function topicText(state: PageState, target: TopicExpansionTarget): string | undefined {
  const node = pageMindMap(state, target.mindmapId)?.nodes.find((n) => n.id === target.nodeId);
  return node ? objectName(node) ?? '' : undefined;
}

/** A topic as the model sees it. */
export interface TopicRef {
  id: string;
  text: string;
}

/** What the app tells the model about the topic to expand. */
export interface TopicExpansionFacts {
  mindmapId: string;
  topic: TopicRef;
  pathFromCentralTopic: TopicRef[];
  siblings: TopicRef[];
  existingChildren: TopicRef[];
}

/** The facts about the topic to expand (its path from the central topic, siblings, children), or null when it is gone. */
export function topicExpansionFacts(state: PageState, target: TopicExpansionTarget): TopicExpansionFacts | null {
  const doc = pageMindMap(state, target.mindmapId);
  if (!doc || !doc.nodes.some((n) => n.id === target.nodeId)) return null;
  const topic = (id: string): TopicRef => ({ id, text: objectName(doc.nodes.find((n) => n.id === id)) ?? '' });
  const ancestors: string[] = [];
  for (let id = getMindMapParentId(doc, target.nodeId); id && !ancestors.includes(id); id = getMindMapParentId(doc, id)) {
    ancestors.unshift(id);
  }
  const parentId = ancestors.at(-1);
  const siblings = parentId ? getMindMapChildrenIds(doc, parentId).filter((id) => id !== target.nodeId) : [];
  return {
    mindmapId: target.mindmapId,
    topic: topic(target.nodeId),
    pathFromCentralTopic: ancestors.map(topic),
    siblings: siblings.map(topic),
    existingChildren: getMindMapChildrenIds(doc, target.nodeId).map(topic),
  };
}

/** The hidden context sent with the message for `facts` (English, never shown to the user). */
export function describeTopicExpansion(facts: TopicExpansionFacts): string {
  return (
    'App context for the message above (added by the app, not typed by the user): the MindMap topic to expand. ' +
    'Add the new topics below it with add_mindmap_children (mindmapId, parentId = topic.id), ' +
    'without repeating its existing children.\n' +
    JSON.stringify(facts)
  );
}

/** `describeTopicExpansion` of the topic's current facts, or null when the topic is gone. */
export function topicExpansionContext(state: PageState, target: TopicExpansionTarget): string | null {
  const facts = topicExpansionFacts(state, target);
  return facts && describeTopicExpansion(facts);
}
