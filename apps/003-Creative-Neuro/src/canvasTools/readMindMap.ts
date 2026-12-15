/**
 * Canvas Tools - the MindMap section of `readCanvas` (`read_canvas` with `mindmapId`)
 * Path: src/canvasTools/readMindMap.ts
 *
 * A MindMap is read as its topic tree: each root (the central topic first, then any Floating
 * Nodes) with its children in Branch order. Topics use the Page summary's field names (`text`,
 * `locked`, `folded`, `selected`) but carry no geometry: their positions are internal to the
 * MindMap and set by its Auto Layout. Summaries and Boundaries are listed after the tree with the
 * ids of the sibling topics they cover; a Summary's own topic (and anything below it) is listed
 * under its Summary, not in the tree.
 */
import type { NeuroNode } from '../types/index.ts';
import type { ProjectState } from '../store/useProjectStore.ts';
import { getBranchEdges } from '../engine/mindmap/mindmapDocumentEngine.ts';
import type { PageMindMap } from './mindMap.ts';

export interface MindMapTopicSummary {
  id: string;
  text?: string;
  locked?: true;
  /** Folded: the topics below it are hidden in the MindMap (still listed here). */
  folded?: true;
  /** A Floating Node: a root of its own, not attached to the central topic. */
  floating?: true;
  selected?: true;
  /** Topics below this one, in order. */
  children?: MindMapTopicSummary[];
}

/** A Summary: a bracket over sibling topics leading to its own topic. */
export interface MindMapSummarySummary {
  id: string;
  /** The sibling topics it covers. */
  nodeIds: string[];
  /** Its Summary topic, with the topics below it. */
  topic?: MindMapTopicSummary;
}

/** A Boundary: an outline around sibling topics and everything below them. */
export interface MindMapBoundarySummary {
  id: string;
  /** The sibling topics it goes around. */
  nodeIds: string[];
  title?: string;
}

export interface MindMapSummary {
  /** The MindMap object's id on the Page. */
  id: string;
  /** The central topic first, then Floating Nodes, each with its subtree. */
  topics: MindMapTopicSummary[];
  /** Only when the MindMap has any. */
  summaries?: MindMapSummarySummary[];
  /** Only when the MindMap has any. */
  boundaries?: MindMapBoundarySummary[];
}

export function summarizeMindMap(state: ProjectState, mindMap: PageMindMap): MindMapSummary {
  const { doc, host } = mindMap;
  const selection = state.activeMindMapSelection;
  const selected = new Set(
    selection && selection.mindmapPath.join('::') === mindMap.path.join('::') ? selection.nodeIds : []
  );

  const childrenOf = new Map<string, string[]>();
  const hasParent = new Set<string>();
  for (const edge of getBranchEdges(doc)) {
    if (hasParent.has(edge.target) || !mindMap.topicsById[edge.target]) continue;
    hasParent.add(edge.target);
    childrenOf.set(edge.source, [...(childrenOf.get(edge.source) ?? []), edge.target]);
  }

  const seen = new Set<string>();
  const summarize = (node: NeuroNode): MindMapTopicSummary => {
    seen.add(node.id);
    const children = (childrenOf.get(node.id) ?? [])
      .filter((id) => !seen.has(id))
      .map((id) => summarize(mindMap.topicsById[id]));
    const topic: MindMapTopicSummary = { id: node.id };
    if (node.data.label) topic.text = node.data.label;
    if (node.locked || node.data.locked) topic.locked = true;
    if (node.data.mindMapCollapsed) topic.folded = true;
    if (node.data.isFloating && node.id !== doc.mainRootId) topic.floating = true;
    if (selected.has(node.id)) topic.selected = true;
    if (children.length > 0) topic.children = children;
    return topic;
  };

  // Summary topics hang off a Summary bracket, not a Branch; they are not roots of the tree.
  const roots = doc.nodes.filter((node) => !hasParent.has(node.id) && !node.data.isSummaryNode);
  roots.sort((a, b) => Number(b.id === doc.mainRootId) - Number(a.id === doc.mainRootId));
  const read: MindMapSummary = { id: host.id, topics: roots.map(summarize) };

  if (doc.summaries.length > 0) {
    read.summaries = doc.summaries.map((summary) => {
      const entry: MindMapSummarySummary = { id: summary.id, nodeIds: [...summary.siblingIds] };
      const topic = summary.summaryNodeId ? mindMap.topicsById[summary.summaryNodeId] : undefined;
      if (topic && !seen.has(topic.id)) entry.topic = summarize(topic);
      return entry;
    });
  }
  if (doc.boundaries.length > 0) {
    read.boundaries = doc.boundaries.map((boundary) => {
      const entry: MindMapBoundarySummary = { id: boundary.id, nodeIds: [...boundary.siblingIds] };
      if (boundary.title) entry.title = boundary.title;
      return entry;
    });
  }
  return read;
}
