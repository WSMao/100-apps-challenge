/**
 * Canvas Tools - reading the canvas as a compact summary for an AI
 * Path: src/canvasTools/read.ts
 *
 * `readCanvas(store, scope)` describes the current Page: its Canvas Objects, Connectors, Logical
 * Groups, Frame nesting and the selection. Only what a model needs, geometry rounded to whole px,
 * optional fields left out instead of false/empty, and a fixed order (a Frame before what it
 * contains, otherwise Page order), so reading the same canvas twice gives the same JSON.
 * Reading never writes the store: no Undo step, no auto-save.
 *
 * A Diagram or MindMap appears here as one object. To describe their inside, add a scope field
 * (e.g. `diagramId`) and an optional section on `PageSummary`, built with `summarizeObject` /
 * `summarizeConnector` so inner objects share the Page's field names. Diagram: `diagramId` adds
 * `diagram`, its inner objects and Connectors (`summarizeDiagram`). MindMap: `mindmapId` adds
 * `mindmap`, its topic tree, Summaries and Boundaries (./readMindMap.ts; topics have no geometry, their layout is automatic).
 * A whole-Page read (no scope) adds the same `mindmap` section for the MindMap whose topics the
 * user has selected, since that selection is not visible on the Page objects.
 */
import type { NeuroEdge, NeuroNode, NeuroNodeType, ShapeType } from '../types/index.ts';
import { resolveAbsoluteNodePos, sortNodesTopologically } from '../utils/frameContainment.ts';
import { CanvasToolError, type CanvasToolStore } from './types.ts';
import { styleFromNodeData, type StyleArgs } from './tools/style.ts';
import { toolShapeName } from './tools/createShape.ts';
import { requireDiagram, type DiagramOnPage } from './diagramScope.ts';
import { requireMindMap, type PageMindMap } from './mindMap.ts';
import type { ProjectState } from '../store/useProjectStore.ts';
import { summarizeMindMap, type MindMapSummary } from './readMindMap.ts';
import { groupIdOf } from './logicalGroups.ts';
import { isLocked } from './lock.ts';

export interface ReadScope {
  /** Read only these Canvas Objects / Connectors (plus the Connectors attached to those objects). */
  ids?: string[];
  /** Read only the selected Canvas Objects / Connectors (plus the Connectors attached to those objects). */
  selectedOnly?: boolean;
  /** Read only this Diagram: its object on the Page plus its inside (`diagram`). */
  diagramId?: string;
  /** Read only this MindMap: its object on the Page plus its topic tree (`mindmap`). */
  mindmapId?: string;
}

export interface ObjectSummary {
  id: string;
  type: NeuroNodeType;
  /** Outline of a Shape (same values as `create_shape`'s `shape`). */
  shape?: ShapeType;
  text?: string;
  /** Left / top edge in Page coordinates (absolute, also for objects inside a Frame). */
  x: number;
  y: number;
  width: number;
  height: number;
  style?: StyleArgs;
  locked?: true;
  /** The Frame this object is directly inside. */
  frameId?: string;
  /** Frame only: folded to its title bar (everything inside is hidden). */
  folded?: true;
  logicalGroupId?: string;
  /** Image only: an AI made a new image for it that waits for the user to choose or discard (#290). */
  pendingImage?: true;
  selected?: true;
}

export interface ConnectorSummary {
  id: string;
  sourceId: string;
  targetId: string;
  label?: string;
  selected?: true;
}

export interface LogicalGroupSummary {
  id: string;
  /** Every member, also those outside a partial read. */
  memberIds: string[];
  style?: StyleArgs;
}

export interface PageSummary {
  page: { id: string; name: string };
  objects: ObjectSummary[];
  connectors: ConnectorSummary[];
  logicalGroups: LogicalGroupSummary[];
  /**
   * When reading with `mindmapId`; also in a whole-Page read while the user has topics of a
   * MindMap selected (that MindMap, its selected topics marked `selected`).
   */
  mindmap?: MindMapSummary;
  /** Only when reading with `diagramId`. */
  diagram?: DiagramSummary;
}

/** The inside of one Diagram. Objects use the Diagram's own coordinates, `frameId` its inner Frames. */
export interface DiagramSummary {
  id: string;
  /** Layout direction of the Diagram (TB, LR, BT or RL). */
  direction: string;
  /** Space between objects in its Auto Layout (compact, normal or spacious). */
  spacing: string;
  objects: ObjectSummary[];
  connectors: ConnectorSummary[];
  logicalGroups: LogicalGroupSummary[];
  /** Its Frames (Mermaid subgraphs), each with the objects directly inside it. */
  frames: DiagramFrameSummary[];
}

export interface DiagramFrameSummary {
  id: string;
  title: string;
  /** Objects directly inside (a nested Frame is listed here; its own members under its own entry). */
  memberIds: string[];
  /** Layout direction inside this Frame; absent when it follows the Diagram. */
  direction?: string;
  folded?: true;
}

const round = (value: number | undefined) => Math.round(value ?? 0);


/**
 * One Canvas Object. `nodesById` resolves the Frame chain for the absolute position (the Page's
 * nodes, or a Diagram's inner nodes); `frameId` is set only when the parent is one of them.
 */
export function summarizeObject(
  node: NeuroNode,
  nodesById: Record<string, NeuroNode>,
  selectedIds: ReadonlySet<string>
): ObjectSummary {
  const { data } = node;
  const position = resolveAbsoluteNodePos(node, nodesById);
  const groupId = groupIdOf(node);
  return withoutUndefined({
    id: node.id,
    type: node.type,
    shape: node.type === 'shape' ? toolShapeName(data.shapeType) : undefined,
    text: data.label || data.title || undefined,
    x: round(position.x),
    y: round(position.y),
    width: round(node.width ?? node.measured?.width ?? node.size?.width),
    height: round(node.height ?? node.measured?.height ?? node.size?.height),
    style: styleFromNodeData({ ...data.style, ...data }),
    locked: isLocked(node) || undefined,
    frameId: node.parentId && nodesById[node.parentId] ? node.parentId : undefined,
    folded: (node.type === 'frame' && data.collapsed) || undefined,
    logicalGroupId: groupId,
    pendingImage: (node.type === 'image' && data.pendingImage) ? true : undefined,
    selected: selectedIds.has(node.id) || undefined,
  });
}

/** Optional fields are left out rather than sent as undefined / false. */
function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

export function summarizeConnector(edge: NeuroEdge, selectedIds: ReadonlySet<string>): ConnectorSummary {
  return withoutUndefined({
    id: edge.id,
    sourceId: edge.source,
    targetId: edge.target,
    label: edge.data?.label || edge.label || undefined,
    selected: selectedIds.has(edge.id) || undefined,
  });
}

export function readCanvas(store: CanvasToolStore, scope: ReadScope = {}): PageSummary {
  const state = store.getState();
  const page = state.pages[state.activePageId];
  const pageNodes = sortNodesTopologically(
    (page?.nodeIds ?? []).map((id) => state.nodes[id]).filter((node): node is NeuroNode => Boolean(node))
  );
  const pageEdges = (page?.edgeIds ?? [])
    .map((id) => state.edges[id])
    .filter((edge): edge is NeuroEdge => Boolean(edge));
  const nodesById: Record<string, NeuroNode> = {};
  for (const node of pageNodes) nodesById[node.id] = node;
  const selectedNodes = new Set(state.selectedNodeIds);
  const selectedEdges = new Set(state.selectedEdgeIds);

  const mindMap = scope.mindmapId !== undefined ? requireMindMap(state, scope.mindmapId) : undefined;
  // A selected topic is only visible inside its MindMap, so a whole-Page read also carries that
  // MindMap's tree (#283): what a request about "this topic" needs, without another read.
  const selectedMindMap = scope.mindmapId === undefined && !scope.ids && !scope.selectedOnly && scope.diagramId === undefined
    ? mindMapWithSelectedTopic(state, new Set(pageNodes.map((node) => node.id)))
    : undefined;
  const diagram = scope.diagramId !== undefined ? requireDiagram(state, scope.diagramId) : undefined;

  // Which objects and Connectors this read covers (all of them unless a scope is given).
  const partial =
    scope.ids !== undefined || scope.selectedOnly === true || mindMap !== undefined || diagram !== undefined;
  const wanted = new Set<string>(scope.ids ?? []);
  if (mindMap) wanted.add(mindMap.host.id);
  if (diagram) wanted.add(diagram.host.id);
  if (scope.selectedOnly) {
    for (const id of selectedNodes) wanted.add(id);
    for (const id of selectedEdges) wanted.add(id);
  }
  const edgeIds = new Set(pageEdges.map((edge) => edge.id));
  const unknown = (scope.ids ?? []).filter((id) => !nodesById[id] && !edgeIds.has(id));
  if (unknown.length > 0) {
    throw new CanvasToolError(`not on the current Page: ${unknown.join(', ')}`);
  }

  const nodes = partial ? pageNodes.filter((node) => wanted.has(node.id)) : pageNodes;
  const inScope = new Set(nodes.map((node) => node.id));
  const edges = partial
    ? pageEdges.filter((edge) => wanted.has(edge.id) || inScope.has(edge.source) || inScope.has(edge.target))
    : pageEdges;

  const summary: PageSummary = {
    page: { id: page?.id ?? state.activePageId, name: page?.title ?? '' },
    objects: nodes.map((node) => summarizeObject(node, nodesById, selectedNodes)),
    connectors: edges.map((edge) => summarizeConnector(edge, selectedEdges)),
    logicalGroups: summarizeGroups(pageNodes, inScope, page?.groupStyles),
  };
  if (mindMap) summary.mindmap = summarizeMindMap(state, mindMap);
  else if (selectedMindMap) summary.mindmap = summarizeMindMap(state, selectedMindMap);
  if (diagram) summary.diagram = summarizeDiagram(state, diagram);
  return summary;
}

/** The MindMap on this Page in which the user has selected topics, if any. */
function mindMapWithSelectedTopic(state: ProjectState, pageNodeIds: ReadonlySet<string>): PageMindMap | undefined {
  const selection = state.activeMindMapSelection;
  if (!selection || selection.mindmapPath.length !== 1 || selection.nodeIds.length === 0) return undefined;
  const [mindmapId] = selection.mindmapPath;
  if (!pageNodeIds.has(mindmapId) || !state.nodes[mindmapId]?.data.mindmap) return undefined;
  const mindMap = requireMindMap(state, mindmapId);
  return selection.nodeIds.some((id) => mindMap.topicsById[id]) ? mindMap : undefined;
}

function summarizeGroups(
  pageNodes: NeuroNode[],
  inScope: ReadonlySet<string>,
  groupStyles: Record<string, Parameters<typeof styleFromNodeData>[0]> | undefined
): LogicalGroupSummary[] {
  const members = new Map<string, string[]>();
  for (const node of pageNodes) {
    const groupId = groupIdOf(node);
    if (!groupId) continue;
    const list = members.get(groupId) ?? [];
    list.push(node.id);
    members.set(groupId, list);
  }
  const groups: LogicalGroupSummary[] = [];
  for (const [id, memberIds] of members) {
    if (!memberIds.some((memberId) => inScope.has(memberId))) continue;
    groups.push(withoutUndefined({ id, memberIds, style: styleFromNodeData(groupStyles?.[id]) }));
  }
  return groups;
}

function summarizeDiagram(state: ReturnType<CanvasToolStore['getState']>, diagram: DiagramOnPage): DiagramSummary {
  const { doc, nodesById } = diagram;
  const diagramId = diagram.host.id;
  const nodes = sortNodesTopologically(doc.nodes);
  const selection = state.activeDiagramSelection;
  const isThisDiagram = selection?.diagramPath.length === 1 && selection.diagramPath[0] === diagramId;
  const selectedNodes = new Set(isThisDiagram ? selection.nodeIds : []);
  const selectedEdges = new Set(isThisDiagram ? selection.edgeIds : []);
  return withoutUndefined({
    id: diagramId,
    direction: doc.diagramOrientation ?? 'TB',
    spacing: doc.layoutSpacing ?? 'normal',
    objects: nodes.map((node) => summarizeObject(node, nodesById, selectedNodes)),
    connectors: doc.edges.map((edge) => summarizeConnector(edge, selectedEdges)),
    logicalGroups: summarizeGroups(nodes, new Set(Object.keys(nodesById)), doc.groupStyles),
    frames: nodes
      .filter((node) => node.type === 'frame')
      .map((frame) =>
        withoutUndefined({
          id: frame.id,
          title: frame.data.title || frame.data.label || '',
          memberIds: nodes.filter((node) => node.parentId === frame.id).map((node) => node.id),
          direction: frame.data.direction,
          folded: (frame.data.collapsed || undefined) as true | undefined,
        })
      ),
  });
}
