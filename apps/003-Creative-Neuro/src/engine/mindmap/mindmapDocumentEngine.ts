/**
 * Creative-Neuro Algorithmic Subsystem - Standalone MindMap Document Engine
 * Layer 2 Zero-DOM Pure TypeScript Engine
 */

import { defaultLabels } from '../defaultLabels.ts';
import type {
  EdgeRoutingType,
  MindMapBoundary,
  MindMapBoundaryTitleStyle,
  MindMapDocument,
  MindMapLayoutDirection,
  MindMapSummary,
  MindMapThemeConfig,
  MindMapThemeLevelStyle,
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
  calculateAlignmentPositions,
  type AlignmentActionType,
} from '../geometry/alignmentEngine.ts';
import {
  buildConnectorGeometryPath,
  computeLabelPositionWithPlacement,
  estimateConnectorLabelSize,
  getBezierControlOffset,
  resolvePerimeterAnchorPoint,
} from '../geometry/graphRoutingEngine.ts';

/** Size assumed for a topic that has not been measured yet. */
export const DEFAULT_MINDMAP_NODE_WIDTH = 156;
export const DEFAULT_MINDMAP_NODE_HEIGHT = 48;

export const DEFAULT_MINDMAP_THEME: MindMapThemeConfig = {
  level1: {
    backgroundColor: '#4f46e5',
    borderColor: '#4338ca',
    color: '#ffffff',
    borderWidth: 2,
  },
  level2: {
    backgroundColor: '#e0f2fe',
    borderColor: '#0284c7',
    color: '#0c4a6e',
    borderWidth: 1.5,
  },
  level3Plus: {
    backgroundColor: '#ffffff',
    borderColor: '#94a3b8',
    color: '#0f172a',
    borderWidth: 1.5,
  },
};

export const MINDMAP_THEME_PRESETS: Array<{
  id: string;
  name: string;
  theme: MindMapThemeConfig;
}> = [
  {
    id: 'indigo',
    name: 'Classic Indigo',
    theme: DEFAULT_MINDMAP_THEME,
  },
  {
    id: 'teal',
    name: 'Ocean Teal',
    theme: {
      level1: { backgroundColor: '#0f766e', borderColor: '#115e59', color: '#ffffff', borderWidth: 2 },
      level2: { backgroundColor: '#ccfbf1', borderColor: '#0d9488', color: '#134e4a', borderWidth: 1.5 },
      level3Plus: { backgroundColor: '#f0fdfa', borderColor: '#5eead4', color: '#115e59', borderWidth: 1.5 },
    },
  },
  {
    id: 'emerald',
    name: 'Emerald Forest',
    theme: {
      level1: { backgroundColor: '#047857', borderColor: '#065f46', color: '#ffffff', borderWidth: 2 },
      level2: { backgroundColor: '#d1fae5', borderColor: '#10b981', color: '#064e3b', borderWidth: 1.5 },
      level3Plus: { backgroundColor: '#ecfdf5', borderColor: '#6ee7b7', color: '#065f46', borderWidth: 1.5 },
    },
  },
  {
    id: 'amber',
    name: 'Sunset Amber',
    theme: {
      level1: { backgroundColor: '#b45309', borderColor: '#92400e', color: '#ffffff', borderWidth: 2 },
      level2: { backgroundColor: '#fef3c7', borderColor: '#f59e0b', color: '#78350f', borderWidth: 1.5 },
      level3Plus: { backgroundColor: '#fffbeb', borderColor: '#fcd34d', color: '#92400e', borderWidth: 1.5 },
    },
  },
  {
    id: 'slate',
    name: 'Midnight Slate',
    theme: {
      level1: { backgroundColor: '#334155', borderColor: '#06b6d4', color: '#f8fafc', borderWidth: 2 },
      level2: { backgroundColor: '#1e293b', borderColor: '#38bdf8', color: '#e2e8f0', borderWidth: 1.5 },
      level3Plus: { backgroundColor: '#0f172a', borderColor: '#475569', color: '#cbd5e1', borderWidth: 1.5 },
    },
  },
];

export function createDefaultMindMapTheme(isDark = false): MindMapThemeConfig {
  if (!isDark) {
    return {
      level1: { ...DEFAULT_MINDMAP_THEME.level1 },
      level2: { ...DEFAULT_MINDMAP_THEME.level2 },
      level3Plus: { ...DEFAULT_MINDMAP_THEME.level3Plus },
    };
  }
  return {
    level1: {
      backgroundColor: '#4f46e5',
      borderColor: '#6366f1',
      color: '#ffffff',
      borderWidth: 2,
    },
    level2: {
      backgroundColor: '#0f172a',
      borderColor: '#0284c7',
      color: '#e0f2fe',
      borderWidth: 1.5,
    },
    level3Plus: {
      backgroundColor: '#1e293b',
      borderColor: '#475569',
      color: '#f1f5f9',
      borderWidth: 1.5,
    },
  };
}

export function getThemeStyleForLevel(
  theme: MindMapThemeConfig,
  depth: number
): MindMapThemeLevelStyle {
  if (depth <= 0) return theme.level1;
  if (depth === 1) return theme.level2;
  return theme.level3Plus;
}

export function normalizeMindMapLayoutDirection(
  dir?: string
): MindMapLayoutDirection {
  if (dir === 'right' || dir === 'left-to-right') return 'left-to-right';
  if (dir === 'left' || dir === 'right-to-left') return 'right-to-left';
  if (dir === 'down' || dir === 'top-to-bottom') return 'top-to-bottom';
  if (dir === 'up' || dir === 'bottom-to-top') return 'bottom-to-top';
  if (dir === 'radial') return 'radial';
  return 'left-to-right';
}

export function createDefaultMindMapDocument(
  options: { isDark?: boolean; initialLabel?: string } = {}
): MindMapDocument {
  const theme = createDefaultMindMapTheme(options.isDark);
  const rootId = `mm_root_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const rootNode: NeuroNode = {
    id: rootId,
    type: 'shape',
    position: { x: 80, y: 120 },
    width: 170,
    height: 54,
    locked: false,
    data: {
      label: options.initialLabel || defaultLabels().mainTopic,
      shapeType: 'pill',
      locked: false,
      isMindMapRoot: true,
      isMainRoot: true,
      mindMapLayout: 'left-to-right',
      backgroundColor: theme.level1.backgroundColor,
      borderColor: theme.level1.borderColor,
      color: theme.level1.color,
      borderWidth: theme.level1.borderWidth ?? 2,
      fontSize: 15,
      fontWeight: 'bold',
      textAlign: 'center',
    },
  };

  return {
    nodes: [rootNode],
    edges: [],
    summaries: [],
    boundaries: [],
    mainRootId: rootId,
    autoLayout: true,
    defaultLayout: 'left-to-right',
    mode: 'editing',
    viewport: { x: 0, y: 0, zoom: 1 },
    theme,
    mermaidCode: `mindmap\n  root((${rootNode.data.label}))`,
    mermaidSyncEnabled: false,
    mermaidRawMode: false,
  };
}

export function createStandaloneMindMapPayload(
  position: Point,
  isDark = false
) {
  const doc = createDefaultMindMapDocument({ isDark });
  return {
    type: 'mindmap' as const,
    position,
    width: 520,
    height: 340,
    locked: false,
    data: {
      label: defaultLabels().untitled,
      title: defaultLabels().untitled,
      locked: false,
      backgroundColor: 'transparent',
      borderColor: 'transparent',
      mindmap: doc,
    },
  };
}

export function computeMindMapViewportForFit(
  nodes: NeuroNode[],
  frameWidth: number,
  frameHeight: number,
  padding = 28
): MindMapViewport {
  const safeW = Math.max(120, frameWidth);
  const safeH = Math.max(80, frameHeight);
  const visibleNodes = nodes.filter((n) => !n.hidden);

  if (visibleNodes.length === 0) {
    return { x: 0, y: 0, zoom: 1 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of visibleNodes) {
    const w = n.width ?? n.measured?.width ?? 160;
    const h = n.height ?? n.measured?.height ?? 52;
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + w);
    maxY = Math.max(maxY, n.position.y + h);
  }

  const contentW = Math.max(1, maxX - minX);
  const contentH = Math.max(1, maxY - minY);
  const availW = Math.max(40, safeW - padding * 2);
  const availH = Math.max(40, safeH - padding * 2);

  const rawZoom = Math.min(availW / contentW, availH / contentH, 1.5);
  const zoom = Math.max(0.15, Math.min(2.5, Number(rawZoom.toFixed(4))));

  const x = (safeW - contentW * zoom) / 2 - minX * zoom;
  const y = (safeH - contentH * zoom) / 2 - minY * zoom;

  return { x, y, zoom };
}

export function computeMindMapViewportToCenterNode(
  nodes: NeuroNode[],
  nodeId: string,
  frameWidth: number,
  frameHeight: number,
  currentZoom = 1
): MindMapViewport {
  const target = nodes.find((n) => n.id === nodeId);
  if (!target) {
    return { x: 0, y: 0, zoom: currentZoom };
  }
  const zoom = Math.max(0.15, Math.min(2.5, currentZoom));
  const w = target.width ?? target.measured?.width ?? 160;
  const h = target.height ?? target.measured?.height ?? 52;
  const cx = target.position.x + w / 2;
  const cy = target.position.y + h / 2;

  return {
    x: frameWidth / 2 - cx * zoom,
    y: frameHeight / 2 - cy * zoom,
    zoom,
  };
}

export interface MindMapWheelEventInput {
  deltaX: number;
  deltaY: number;
  deltaMode?: number;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  pointerX: number;
  pointerY: number;
  allowSideWheelZoom?: boolean;
}

export function computeMindMapWheelViewport(
  viewport: MindMapViewport,
  input: MindMapWheelEventInput
): MindMapViewport {
  const unitScale = input.deltaMode === 1 ? 16 : input.deltaMode === 2 ? 100 : 1;
  const dx = input.deltaX * unitScale;
  const dy = input.deltaY * unitScale;

  // 1. Shift + vertical wheel (or Shift + horizontal converted by OS) -> horizontal scroll
  if (input.shiftKey) {
    const scrollDelta = dy !== 0 ? dy : dx;
    if (scrollDelta === 0) return viewport;
    return {
      ...viewport,
      x: viewport.x - scrollDelta * 4,
    };
  }

  // 2. Cmd/Ctrl + wheel (trackpad pinch) OR pure side-wheel (deltaX !== 0 && deltaY === 0) -> zoom
  const isPinchZoom = input.metaKey || input.ctrlKey;
  const isSideWheelZoom =
    !isPinchZoom && (input.allowSideWheelZoom ?? true) && dx !== 0 && Math.abs(dy) === 0;
  if (isPinchZoom || isSideWheelZoom) {
    const zoomDelta = dy !== 0 ? dy : dx;
    if (zoomDelta === 0) return viewport;
    const sensitivity = input.ctrlKey && !input.metaKey ? 0.012 : 0.002;
    const factor = Math.exp(-zoomDelta * sensitivity);
    const nextZoom = Math.min(2.5, Math.max(0.15, viewport.zoom * factor));
    const ratio = nextZoom / viewport.zoom;
    return {
      x: input.pointerX - (input.pointerX - viewport.x) * ratio,
      y: input.pointerY - (input.pointerY - viewport.y) * ratio,
      zoom: nextZoom,
    };
  }

  // 3. Vertical wheel -> vertical scroll (plus any diagonal deltaX)
  if (dy !== 0 || dx !== 0) {
    return {
      ...viewport,
      x: viewport.x - dx * 4,
      y: viewport.y - dy * 4,
    };
  }

  return viewport;
}

export function hasMindMapContentOverflow(
  nodes: NeuroNode[],
  viewport: MindMapViewport,
  frameWidth: number,
  frameHeight: number
): boolean {
  const visible = nodes.filter((n) => !n.hidden);
  if (visible.length === 0) return false;
  for (const n of visible) {
    const w = n.width ?? n.measured?.width ?? 160;
    const h = n.height ?? n.measured?.height ?? 52;
    const left = n.position.x * viewport.zoom + viewport.x;
    const top = n.position.y * viewport.zoom + viewport.y;
    const right = (n.position.x + w) * viewport.zoom + viewport.x;
    const bottom = (n.position.y + h) * viewport.zoom + viewport.y;
    if (left < 0 || top < 0 || right > frameWidth || bottom > frameHeight) {
      return true;
    }
  }
  return false;
}

export interface ResolvedMindMapPath {
  rootPageNode: NeuroNode;
  targetNode: NeuroNode;
  doc: MindMapDocument;
}

export function resolveMindMapByPath(
  nodes: Record<string, NeuroNode>,
  mindmapPath: string[]
): ResolvedMindMapPath | null {
  if (!Array.isArray(mindmapPath) || mindmapPath.length === 0) return null;
  const rootPageNode = nodes[mindmapPath[0]];
  if (!rootPageNode) return null;

  // A MindMap hosted inside a Diagram: the path first descends through Diagram documents
  // (`[diagramId, ...nestedDiagramIds, mindmapId, ...nestedMindMapIds]`). The MindMap itself
  // keeps using its own interaction layer; only its location is resolved here.
  let startNode: NeuroNode = rootPageNode;
  let start = 1;
  while (startNode.type === 'diagram' && start < mindmapPath.length) {
    const hosted: NeuroNode | undefined = startNode.data?.diagram?.nodes.find(
      (n) => n.id === mindmapPath[start]
    );
    if (!hosted) return null;
    startNode = hosted;
    start += 1;
  }
  if (startNode.type !== 'mindmap' || !startNode.data?.mindmap) {
    return null;
  }
  let currentNode: NeuroNode = startNode;
  let currentDoc: MindMapDocument = startNode.data.mindmap;
  for (let i = start; i < mindmapPath.length; i++) {
    const child = currentDoc.nodes.find((n) => n.id === mindmapPath[i]);
    if (!child || child.type !== 'mindmap' || !child.data?.mindmap) {
      return null;
    }
    currentNode = child;
    currentDoc = child.data.mindmap;
  }
  return {
    rootPageNode,
    targetNode: currentNode,
    doc: currentDoc,
  };
}

export interface ViewportRectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function clientPointToMindMapWorld(
  clientX: number,
  clientY: number,
  viewportRect: ViewportRectLike,
  frameWidth: number,
  frameHeight: number,
  viewport: MindMapViewport
): Point {
  const scaleX =
    frameWidth > 0 && viewportRect.width > 0 ? viewportRect.width / frameWidth : 1;
  const scaleY =
    frameHeight > 0 && viewportRect.height > 0 ? viewportRect.height / frameHeight : 1;
  const localX = (clientX - viewportRect.left) / (scaleX || 1);
  const localY = (clientY - viewportRect.top) / (scaleY || 1);
  const z = viewport.zoom || 1;
  return {
    x: (localX - viewport.x) / z,
    y: (localY - viewport.y) / z,
  };
}

export function getBranchEdges(doc: MindMapDocument): NeuroEdge[] {
  return doc.edges.filter((e) => (e.data?.edgeKind || 'branch') !== 'connector');
}

export function getNodeDepthInMindMap(
  doc: MindMapDocument,
  nodeId: string
): number {
  const parentMap = new Map<string, string>();
  for (const e of getBranchEdges(doc)) {
    if (!parentMap.has(e.target)) {
      parentMap.set(e.target, e.source);
    }
  }
  let depth = 0;
  let curr: string | undefined = nodeId;
  const seen = new Set<string>();
  while (curr && parentMap.has(curr) && !seen.has(curr)) {
    seen.add(curr);
    curr = parentMap.get(curr);
    depth += 1;
  }
  return depth;
}

export interface AddMindMapInnerNodeOptions {
  id?: string;
  type?: NeuroNodeType;
  shapeType?: ShapeType;
  position: Point;
  width?: number;
  height?: number;
  label?: string;
  parentId?: string;
  isFloating?: boolean;
  isMindMapRoot?: boolean;
  isMainRoot?: boolean;
  isDark?: boolean;
  data?: Partial<NeuroNodeData>;
}

export function addNodeToMindMapDocument(
  doc: MindMapDocument,
  options: AddMindMapInnerNodeOptions
): { doc: MindMapDocument; nodeId: string; edgeId?: string } {
  const resolvedType: NeuroNodeType = options.type || 'shape';
  const isDark = Boolean(options.isDark);
  const nodeId =
    options.id ||
    `mm_n_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const parentNode = options.parentId
    ? doc.nodes.find((n) => n.id === options.parentId)
    : undefined;

  const isRootNode = Boolean(
    options.isFloating || options.isMindMapRoot || options.isMainRoot
  );
  const depth = parentNode
    ? getNodeDepthInMindMap(doc, parentNode.id) + 1
    : 0;
  const levelStyle = getThemeStyleForLevel(doc.theme, depth);

  const isText = resolvedType === 'text';
  const isImage = resolvedType === 'image';
  const isDiagram = resolvedType === 'diagram';
  const isMindMap = resolvedType === 'mindmap';

  const defaultW = isMindMap
    ? 380
    : isDiagram
    ? 300
    : isImage
    ? 220
    : isText
    ? 170
    : 156;
  const defaultH = isMindMap
    ? 260
    : isDiagram
    ? 220
    : isImage
    ? 160
    : isText
    ? 44
    : options.shapeType === 'diamond'
    ? 76
    : 48;

  const defaultLabel =
    options.label ??
    options.data?.label ??
    (isText
      ? defaultLabels().typeText
      : isImage
      ? defaultLabels().image
      : isDiagram
      ? defaultLabels().nestedDiagram
      : isMindMap
      ? defaultLabels().nestedMindMap
      : options.isFloating
      ? defaultLabels().floatingTopic
      : isRootNode
      ? defaultLabels().topic
      : defaultLabels().subtopic);

  const resolvedBg =
    options.data?.backgroundColor ??
    (doc.themeCustomized
      ? levelStyle.backgroundColor
      : isText || isImage || isMindMap
      ? 'transparent'
      : isDiagram
      ? isDark
        ? '#0f172a'
        : '#ffffff'
      : levelStyle.backgroundColor);

  const resolvedBorder =
    options.data?.borderColor ??
    (doc.themeCustomized
      ? levelStyle.borderColor
      : isText || isImage || isMindMap
      ? 'transparent'
      : isDiagram
      ? isDark
        ? '#334155'
        : '#cbd5e1'
      : levelStyle.borderColor);

  const resolvedTextColor =
    options.data?.color ??
    (doc.themeCustomized
      ? levelStyle.color
      : isText || isDiagram
      ? isDark
        ? '#f8fafc'
        : '#0f172a'
      : levelStyle.color);

  const resolvedLayout =
    options.data?.mindMapLayout ??
    parentNode?.data?.mindMapLayout ??
    doc.defaultLayout ??
    'left-to-right';

  const newNodeData: NeuroNodeData = {
    ...options.data,
    label: defaultLabel,
    ...(isDiagram
      ? {
          title: options.data?.title || defaultLabel,
          diagramKind: options.data?.diagramKind || 'flowchart',
          diagramMode: 'embedded',
          diagramOrientation: options.data?.diagramOrientation || 'TB',
          mermaidCode:
            options.data?.mermaidCode ||
            'flowchart TD\n  Start([Start]) --> Process[Action]\n  Process --> End([Done])',
        }
      : {}),
    ...(isMindMap
      ? {
          title: options.data?.title || defaultLabel,
          mindmap:
            options.data?.mindmap ||
            createDefaultMindMapDocument({ isDark, initialLabel: defaultLabel }),
        }
      : {}),
    shapeType:
      options.shapeType ||
      options.data?.shapeType ||
      (isText || isImage || isDiagram || isMindMap
        ? undefined
        : isRootNode
        ? 'pill'
        : 'rounded'),
    isMindMapRoot: isRootNode,
    isMainRoot: Boolean(options.isMainRoot),
    isFloating: Boolean(options.isFloating),
    mindMapLayout: resolvedLayout,
    backgroundColor: resolvedBg,
    borderColor: resolvedBorder,
    borderWidth:
      options.data?.borderWidth ??
      (doc.themeCustomized
        ? levelStyle.borderWidth ?? 1.5
        : isText || isImage || isMindMap
        ? 0
        : levelStyle.borderWidth ?? 1.5),
    color: resolvedTextColor,
    fontSize: options.data?.fontSize ?? (depth === 0 ? 15 : 13),
    fontWeight: options.data?.fontWeight ?? (depth === 0 ? 'bold' : 'normal'),
    textAlign: options.data?.textAlign ?? 'center',
  };

  const newNode: NeuroNode = {
    id: nodeId,
    type: resolvedType,
    position: { ...options.position },
    width: options.width ?? defaultW,
    height: options.height ?? defaultH,
    locked: false,
    data: newNodeData,
  };

  let nextEdges = doc.edges;
  let edgeId: string | undefined;
  if (parentNode) {
    edgeId = `mm_e_${parentNode.id}_${nodeId}_${Math.random().toString(36).slice(2, 6)}`;
    const branchEdge: NeuroEdge = {
      id: edgeId,
      source: parentNode.id,
      target: nodeId,
      type: 'bezier',
      data: {
        edgeKind: 'branch',
        routingType: 'bezier',
        arrowEnd: false,
      },
    };
    nextEdges = [...doc.edges, branchEdge];
  }

  return {
    nodeId,
    edgeId,
    doc: {
      ...doc,
      nodes: [...doc.nodes, newNode],
      edges: nextEdges,
    },
  };
}

export interface AddMindMapConnectorParams {
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  routingType?: EdgeRoutingType;
  label?: string;
  data?: Partial<NeuroEdgeData>;
}

export function addConnectorToMindMapDocument(
  doc: MindMapDocument,
  params: AddMindMapConnectorParams
): { doc: MindMapDocument; edgeId: string } | null {
  if (!params.source || !params.target) {
    return null;
  }
  const hasSource =
    doc.nodes.some((n) => n.id === params.source) ||
    doc.boundaries.some((b) => b.id === params.source);
  const hasTarget =
    doc.nodes.some((n) => n.id === params.target) ||
    doc.boundaries.some((b) => b.id === params.target);
  if (!hasSource || !hasTarget) return null;

  const edgeId = `mm_conn_${params.source}_${params.target}_${Math.random().toString(36).slice(2, 6)}`;
  const routing = params.routingType || 'smoothstep';
  const newEdge: NeuroEdge = {
    id: edgeId,
    source: params.source,
    target: params.target,
    sourceHandle: params.sourceHandle,
    targetHandle: params.targetHandle,
    type: routing,
    label: params.label,
    data: {
      arrowEnd: true,
      jumpArc: false,
      ...params.data,
      label: params.label ?? params.data?.label,
      routingType: routing,
      edgeKind: 'connector',
    },
  };

  return {
    edgeId,
    doc: {
      ...doc,
      edges: [...doc.edges, newEdge],
    },
  };
}

export function updateNodeInMindMapDocument(
  doc: MindMapDocument,
  nodeId: string,
  patch: Omit<Partial<NeuroNode>, 'data'> & { data?: Partial<NeuroNodeData> }
): MindMapDocument {
  let changed = false;
  const nextNodes = doc.nodes.map((n) => {
    if (n.id !== nodeId) return n;
    changed = true;
    return {
      ...n,
      ...patch,
      position: patch.position ? { ...patch.position } : n.position,
      data: patch.data ? { ...n.data, ...patch.data } : n.data,
    };
  });
  if (!changed) return doc;
  const nextDoc = { ...doc, nodes: nextNodes };
  const resized =
    patch.width !== undefined ||
    patch.height !== undefined ||
    patch.measured !== undefined;
  return resized && nextDoc.autoLayout ? layoutMindMapDocument(nextDoc) : nextDoc;
}

/**
 * Aligns or distributes selected inner MindMap nodes.
 * - When `doc.autoLayout` is false: aligns all unlocked selected nodes freely.
 * - When `doc.autoLayout` is true: aligns only unlocked Root / Floating nodes
 *   (and translates their subtrees via `layoutMindMapDocument`), leaving tree
 *   children governed by Auto Layout untouched. If fewer than 2 Root / Floating
 *   nodes are selected, performs a silent no-op.
 */
export function alignMindMapNodesInDocument(
  doc: MindMapDocument,
  nodeIds: string[],
  action: AlignmentActionType
): MindMapDocument {
  const idSet = new Set(nodeIds);
  const selectedNodes = doc.nodes.filter((n) => idSet.has(n.id) && !n.hidden);
  if (selectedNodes.length < 2) return doc;

  if (doc.autoLayout) {
    const branchEdges = getBranchEdges(doc);
    const hasIncoming = new Set<string>();
    for (const e of branchEdges) {
      hasIncoming.add(e.target);
    }
    const targetRoots = selectedNodes.filter(
      (n) => !n.data.isSummaryNode && !hasIncoming.has(n.id)
    );
    if (targetRoots.length < 2) return doc;

    const updates = calculateAlignmentPositions(targetRoots, action);
    const updatedIds = Object.keys(updates);
    if (updatedIds.length === 0) return doc;

    let changed = false;
    const nextNodes = doc.nodes.map((n) => {
      const nextPos = updates[n.id];
      if (!nextPos || n.locked || n.data?.locked) return n;
      if (nextPos.x === n.position.x && nextPos.y === n.position.y) return n;
      changed = true;
      return { ...n, position: nextPos };
    });
    if (!changed) return doc;
    return layoutMindMapDocument({ ...doc, nodes: nextNodes });
  }

  const updates = calculateAlignmentPositions(selectedNodes, action);
  const updatedIds = Object.keys(updates);
  if (updatedIds.length === 0) return doc;

  let changed = false;
  const nextNodes = doc.nodes.map((n) => {
    const nextPos = updates[n.id];
    if (!nextPos || n.locked || n.data?.locked) return n;
    if (nextPos.x === n.position.x && nextPos.y === n.position.y) return n;
    changed = true;
    return { ...n, position: nextPos };
  });
  if (!changed) return doc;
  return syncMindMapSummaryNodes({ ...doc, nodes: nextNodes });
}

export function updateEdgeInMindMapDocument(
  doc: MindMapDocument,
  edgeId: string,
  patch: Omit<Partial<NeuroEdge>, 'data'> & { data?: Partial<NeuroEdgeData> }
): MindMapDocument {
  let changed = false;
  const nextEdges = doc.edges.map((e) => {
    if (e.id !== edgeId) return e;
    changed = true;
    return {
      ...e,
      ...patch,
      data: patch.data ? { ...e.data, ...patch.data } : e.data,
    };
  });
  return changed ? { ...doc, edges: nextEdges } : doc;
}

export function deleteSelectionFromMindMapDocument(
  doc: MindMapDocument,
  selection: {
    nodeIds?: string[];
    edgeIds?: string[];
    summaryIds?: string[];
    boundaryIds?: string[];
    deleteSubtree?: boolean;
  }
): MindMapDocument {
  const nodeIdSet = new Set(selection.nodeIds || []);
  if (selection.deleteSubtree) {
    for (const nid of [...nodeIdSet]) {
      for (const subId of getMindMapSubtreeIds(doc, nid, true)) {
        nodeIdSet.add(subId);
      }
    }
  }
  const edgeIdSet = new Set(selection.edgeIds || []);
  const summaryIdSet = new Set(selection.summaryIds || []);
  const boundaryIdSet = new Set(selection.boundaryIds || []);

  // Deleting a Summary entry removes its summaryNodeId too, and deleting a summaryNode removes its Summary entry
  for (const s of doc.summaries) {
    if (summaryIdSet.has(s.id) && s.summaryNodeId) {
      nodeIdSet.add(s.summaryNodeId);
    }
    if (s.summaryNodeId && nodeIdSet.has(s.summaryNodeId)) {
      summaryIdSet.add(s.id);
    }
  }

  const nextNodes = doc.nodes.filter((n) => !nodeIdSet.has(n.id));
  const nextEdges = doc.edges.filter(
    (e) =>
      !edgeIdSet.has(e.id) &&
      !nodeIdSet.has(e.source) &&
      !nodeIdSet.has(e.target) &&
      !boundaryIdSet.has(e.source) &&
      !boundaryIdSet.has(e.target)
  );
  const nextSummaries = doc.summaries
    .filter((s) => !summaryIdSet.has(s.id))
    .map((s) => ({
      ...s,
      siblingIds: s.siblingIds.filter((sid) => !nodeIdSet.has(sid)),
    }))
    .filter((s) => s.siblingIds.length >= 1);

  const nextBoundaries = doc.boundaries
    .filter((b) => !boundaryIdSet.has(b.id))
    .map((b) => ({
      ...b,
      siblingIds: b.siblingIds.filter((sid) => !nodeIdSet.has(sid)),
    }))
    .filter((b) => b.siblingIds.length >= 1);

  let nextMainRootId = doc.mainRootId;
  if (nextMainRootId && nodeIdSet.has(nextMainRootId)) {
    const fallback =
      nextNodes.find((n) => n.data.isMindMapRoot) || nextNodes[0] || null;
    nextMainRootId = fallback ? fallback.id : null;
  }

  const resDoc: MindMapDocument = {
    ...doc,
    nodes: nextNodes.map((n) =>
      n.id === nextMainRootId
        ? { ...n, data: { ...n.data, isMainRoot: true, isMindMapRoot: true } }
        : n
    ),
    edges: nextEdges,
    summaries: nextSummaries,
    boundaries: nextBoundaries,
    mainRootId: nextMainRootId,
  };
  return resDoc.autoLayout ? layoutMindMapDocument(resDoc) : resDoc;
}

// ============================================================================
// Ticket #64: Tree Hierarchy, 5 Inheritable Layouts, Collapse/Expand & Drag
// ============================================================================

export function getMindMapParentId(
  doc: MindMapDocument,
  nodeId: string
): string | null {
  for (const e of getBranchEdges(doc)) {
    if (e.target === nodeId) {
      return e.source;
    }
  }
  return null;
}

export function getMindMapChildrenIds(
  doc: MindMapDocument,
  nodeId: string
): string[] {
  const res: string[] = [];
  for (const e of getBranchEdges(doc)) {
    if (e.source === nodeId) {
      res.push(e.target);
    }
  }
  return res;
}

export function getMindMapSubtreeIds(
  doc: MindMapDocument,
  rootId: string,
  includeSelf = true
): string[] {
  const childrenMap = new Map<string, string[]>();
  for (const e of getBranchEdges(doc)) {
    const arr = childrenMap.get(e.source) || [];
    arr.push(e.target);
    childrenMap.set(e.source, arr);
  }
  const visited = new Set<string>();
  const result: string[] = [];
  const dfs = (curr: string) => {
    if (visited.has(curr)) return;
    visited.add(curr);
    if (curr !== rootId || includeSelf) {
      result.push(curr);
    }
    const kids = childrenMap.get(curr) || [];
    for (const k of kids) {
      dfs(k);
    }
  };
  dfs(rootId);
  return result;
}

export function getMindMapDescendantCount(
  doc: MindMapDocument,
  nodeId: string
): number {
  return getMindMapSubtreeIds(doc, nodeId, false).length;
}

function isInnerNodeLocked(node: NeuroNode): boolean {
  return Boolean(node.locked || node.data?.locked);
}

function getEffectiveDirectionForNode(
  node: NeuroNode,
  defaultLayout: MindMapLayoutDirection,
  radialWingSide?: 'left-to-right' | 'right-to-left'
): MindMapLayoutDirection {
  const raw = normalizeMindMapLayoutDirection(
    node.data.mindMapLayout || defaultLayout
  );
  if (raw === 'radial' && radialWingSide) {
    return radialWingSide;
  }
  return raw;
}

interface SubtreeBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface SubtreeLayoutCalc {
  offsets: Map<string, Point>;
  bbox: SubtreeBox;
}

const MM_H_GAP = 56;
const MM_V_GAP = 46;
const MM_SIBLING_V_GAP = 20;
const MM_SIBLING_H_GAP = 24;

export function layoutMindMapDocument(
  doc: MindMapDocument,
  options: { force?: boolean } = {}
): MindMapDocument {
  if (!options.force && !doc.autoLayout) {
    return doc;
  }

  const nodeMap = new Map<string, NeuroNode>();
  for (const n of doc.nodes) {
    nodeMap.set(n.id, n);
  }

  const branchEdges = getBranchEdges(doc);
  const childrenMap = new Map<string, string[]>();
  const hasIncoming = new Set<string>();
  for (const e of branchEdges) {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target)) continue;
    hasIncoming.add(e.target);
    const list = childrenMap.get(e.source) || [];
    list.push(e.target);
    childrenMap.set(e.source, list);
  }

  const roots = doc.nodes.filter(
    (n) => !n.hidden && !n.data.isSummaryNode && !hasIncoming.has(n.id)
  );

  const visitedLayout = new Set<string>();

  const computeSubtree = (
    uId: string,
    radialWingSide?: 'left-to-right' | 'right-to-left'
  ): SubtreeLayoutCalc => {
    const u = nodeMap.get(uId)!;
    const uw = u.width ?? u.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
    const uh = u.height ?? u.measured?.height ?? 48;

    const offsets = new Map<string, Point>();
    offsets.set(uId, { x: 0, y: 0 });
    visitedLayout.add(uId);

    const visibleKids = (childrenMap.get(uId) || []).filter((cid) => {
      const child = nodeMap.get(cid);
      return Boolean(child && !child.hidden && !visitedLayout.has(cid));
    });

    if (visibleKids.length === 0 || u.data.mindMapCollapsed) {
      return {
        offsets,
        bbox: { minX: 0, minY: 0, maxX: uw, maxY: uh },
      };
    }

    const dir = getEffectiveDirectionForNode(
      u,
      doc.defaultLayout,
      radialWingSide
    );
    const childWingSide = dir === 'radial' ? undefined : radialWingSide;

    const layoutVerticalStack = (
      kidIds: string[],
      side: 'left-to-right' | 'right-to-left',
      wingFallback?: 'left-to-right' | 'right-to-left'
    ): Array<{ cid: string; calc: SubtreeLayoutCalc; dx: number; dy: number }> => {
      const calcs = kidIds.map((cid) => ({
        cid,
        calc: computeSubtree(cid, wingFallback),
      }));
      const boundaries = doc.boundaries || [];
      const extras = calcs.map((item, idx) => {
        const prevCid = idx > 0 ? calcs[idx - 1].cid : null;
        const nextCid = idx < calcs.length - 1 ? calcs[idx + 1].cid : null;
        let extraTop = 0;
        let extraBottom = 0;
        for (const b of boundaries) {
          if (!b.siblingIds.includes(item.cid)) continue;
          if (!prevCid || !b.siblingIds.includes(prevCid)) {
            extraTop = Math.max(extraTop, b.title ? 42 : 16);
          }
          if (!nextCid || !b.siblingIds.includes(nextCid)) {
            extraBottom = Math.max(extraBottom, 16);
          }
        }
        return { extraTop, extraBottom };
      });
      const totalH =
        calcs.reduce(
          (sum, item, idx) =>
            sum +
            (item.calc.bbox.maxY - item.calc.bbox.minY) +
            extras[idx].extraTop +
            extras[idx].extraBottom,
          0
        ) +
        MM_SIBLING_V_GAP * Math.max(0, calcs.length - 1);

      let cursorY = uh / 2 - totalH / 2;
      const placed: Array<{
        cid: string;
        calc: SubtreeLayoutCalc;
        dx: number;
        dy: number;
      }> = [];

      for (let idx = 0; idx < calcs.length; idx += 1) {
        const item = calcs[idx];
        const { extraTop, extraBottom } = extras[idx];
        const boxH = item.calc.bbox.maxY - item.calc.bbox.minY;
        const dx =
          side === 'left-to-right'
            ? uw + MM_H_GAP - item.calc.bbox.minX
            : -MM_H_GAP - item.calc.bbox.maxX;
        const dy = cursorY + extraTop - item.calc.bbox.minY;
        placed.push({ ...item, dx, dy });
        cursorY += extraTop + boxH + extraBottom + MM_SIBLING_V_GAP;
      }
      return placed;
    };

    const layoutHorizontalStack = (
      kidIds: string[],
      side: 'top-to-bottom' | 'bottom-to-top',
      wingFallback?: 'left-to-right' | 'right-to-left'
    ): Array<{ cid: string; calc: SubtreeLayoutCalc; dx: number; dy: number }> => {
      const calcs = kidIds.map((cid) => ({
        cid,
        calc: computeSubtree(cid, wingFallback),
      }));
      const boundaries = doc.boundaries || [];
      const extras = calcs.map((item, idx) => {
        const prevCid = idx > 0 ? calcs[idx - 1].cid : null;
        const nextCid = idx < calcs.length - 1 ? calcs[idx + 1].cid : null;
        let extraLeft = 0;
        let extraRight = 0;
        let extraTitleTop = 0;
        for (const b of boundaries) {
          if (!b.siblingIds.includes(item.cid)) continue;
          if (!prevCid || !b.siblingIds.includes(prevCid)) {
            extraLeft = Math.max(extraLeft, 16);
          }
          if (!nextCid || !b.siblingIds.includes(nextCid)) {
            extraRight = Math.max(extraRight, 16);
          }
          if (b.title) {
            extraTitleTop = Math.max(extraTitleTop, 26);
          }
        }
        return { extraLeft, extraRight, extraTitleTop };
      });
      const totalW =
        calcs.reduce(
          (sum, item, idx) =>
            sum +
            (item.calc.bbox.maxX - item.calc.bbox.minX) +
            extras[idx].extraLeft +
            extras[idx].extraRight,
          0
        ) +
        MM_SIBLING_H_GAP * Math.max(0, calcs.length - 1);

      let cursorX = uw / 2 - totalW / 2;
      const placed: Array<{
        cid: string;
        calc: SubtreeLayoutCalc;
        dx: number;
        dy: number;
      }> = [];

      for (let idx = 0; idx < calcs.length; idx += 1) {
        const item = calcs[idx];
        const { extraLeft, extraRight, extraTitleTop } = extras[idx];
        const boxW = item.calc.bbox.maxX - item.calc.bbox.minX;
        const dx = cursorX + extraLeft - item.calc.bbox.minX;
        const dy =
          side === 'top-to-bottom'
            ? uh + MM_V_GAP + extraTitleTop - item.calc.bbox.minY
            : -MM_V_GAP - item.calc.bbox.maxY;
        placed.push({ ...item, dx, dy });
        cursorX += extraLeft + boxW + extraRight + MM_SIBLING_H_GAP;
      }
      return placed;
    };

    let placedGroups: Array<{
      cid: string;
      calc: SubtreeLayoutCalc;
      dx: number;
      dy: number;
    }> = [];

    if (dir === 'left-to-right') {
      placedGroups = layoutVerticalStack(visibleKids, 'left-to-right', childWingSide);
    } else if (dir === 'right-to-left') {
      placedGroups = layoutVerticalStack(visibleKids, 'right-to-left', childWingSide);
    } else if (dir === 'top-to-bottom') {
      placedGroups = layoutHorizontalStack(visibleKids, 'top-to-bottom', childWingSide);
    } else if (dir === 'bottom-to-top') {
      placedGroups = layoutHorizontalStack(visibleKids, 'bottom-to-top', childWingSide);
    } else {
      // Radial: balance kids between right & left sides around parent
      const splitIdx = Math.ceil(visibleKids.length / 2);
      const rightKids = visibleKids.slice(0, splitIdx);
      const leftKids = visibleKids.slice(splitIdx);
      placedGroups = [
        ...layoutVerticalStack(rightKids, 'left-to-right', 'left-to-right'),
        ...layoutVerticalStack(leftKids, 'right-to-left', 'right-to-left'),
      ];
    }

    let minX = 0;
    let minY = 0;
    let maxX = uw;
    let maxY = uh;

    for (const grp of placedGroups) {
      for (const [subId, pt] of grp.calc.offsets.entries()) {
        offsets.set(subId, {
          x: Math.round(pt.x + grp.dx),
          y: Math.round(pt.y + grp.dy),
        });
      }
      minX = Math.min(minX, grp.calc.bbox.minX + grp.dx);
      minY = Math.min(minY, grp.calc.bbox.minY + grp.dy);
      maxX = Math.max(maxX, grp.calc.bbox.maxX + grp.dx);
      maxY = Math.max(maxY, grp.calc.bbox.maxY + grp.dy);
    }

    return {
      offsets,
      bbox: { minX, minY, maxX, maxY },
    };
  };

  const finalPositions = new Map<string, Point>();
  for (const root of roots) {
    const kids = childrenMap.get(root.id) || [];
    if (kids.length === 0 && !root.data.isMindMapRoot) {
      // Unattached multi-type items keep exact placement
      finalPositions.set(root.id, { ...root.position });
      continue;
    }
    const calc = computeSubtree(root.id);
    const anchor = root.position;
    for (const [nid, localPt] of calc.offsets.entries()) {
      const targetNode = nodeMap.get(nid);
      if (targetNode && isInnerNodeLocked(targetNode) && nid !== root.id) {
        finalPositions.set(nid, { ...targetNode.position });
      } else {
        finalPositions.set(nid, {
          x: Math.round(anchor.x + localPt.x),
          y: Math.round(anchor.y + localPt.y),
        });
      }
    }
  }

  const primaryLaidOutDoc: MindMapDocument = {
    ...doc,
    nodes: doc.nodes.map((n) => {
      const pos = finalPositions.get(n.id);
      return pos ? { ...n, position: pos } : n;
    }),
  };

  const syncedSummaryDoc = syncMindMapSummaryNodes(primaryLaidOutDoc);

  // Layout subtrees rooted at Summary Nodes so multi-child branches from Summary never overlap
  const summaryNodes = syncedSummaryDoc.nodes.filter(
    (n) => !n.hidden && Boolean(n.data.isSummaryNode)
  );
  if (summaryNodes.length === 0) {
    return syncedSummaryDoc;
  }

  for (const sn of syncedSummaryDoc.nodes) {
    nodeMap.set(sn.id, sn);
  }
  const summaryChildPositions = new Map<string, Point>();
  for (const sumNode of summaryNodes) {
    const sumKids = childrenMap.get(sumNode.id) || [];
    if (sumKids.length === 0) continue;
    const calc = computeSubtree(sumNode.id);
    const anchor = sumNode.position;
    for (const [nid, localPt] of calc.offsets.entries()) {
      if (nid === sumNode.id) continue;
      const targetNode = nodeMap.get(nid);
      if (targetNode && isInnerNodeLocked(targetNode)) {
        summaryChildPositions.set(nid, { ...targetNode.position });
      } else {
        summaryChildPositions.set(nid, {
          x: Math.round(anchor.x + localPt.x),
          y: Math.round(anchor.y + localPt.y),
        });
      }
    }
  }

  if (summaryChildPositions.size === 0) {
    return syncedSummaryDoc;
  }

  return {
    ...syncedSummaryDoc,
    nodes: syncedSummaryDoc.nodes.map((n) => {
      const pos = summaryChildPositions.get(n.id);
      return pos ? { ...n, position: pos } : n;
    }),
  };
}

function applyThemeColorForDepth(
  node: NeuroNode,
  theme: MindMapThemeConfig,
  depth: number,
  forceAllTypes = false
): NeuroNode {
  if (
    !forceAllTypes &&
    (node.type === 'text' ||
      node.type === 'image' ||
      node.type === 'diagram' ||
      node.type === 'mindmap')
  ) {
    return node;
  }
  const overrides = new Set(node.data.mindMapStyleOverrides || []);
  const style = getThemeStyleForLevel(theme, depth);
  const nextData = { ...node.data };
  if (!overrides.has('backgroundColor')) {
    nextData.backgroundColor = style.backgroundColor;
  }
  if (!overrides.has('borderColor')) {
    nextData.borderColor = style.borderColor;
  }
  if (!overrides.has('color')) {
    nextData.color = style.color;
  }
  if (!overrides.has('borderWidth') && style.borderWidth !== undefined) {
    nextData.borderWidth = style.borderWidth;
  }
  return {
    ...node,
    data: nextData,
  };
}

export function setMainRootInMindMapDocument(
  doc: MindMapDocument,
  rootId: string
): MindMapDocument {
  const target = doc.nodes.find((n) => n.id === rootId);
  if (!target || getMindMapParentId(doc, rootId) !== null || target.data.isSummaryNode) {
    return doc;
  }
  return {
    ...doc,
    mainRootId: rootId,
    nodes: doc.nodes.map((n) => {
      if (n.id === rootId) {
        return {
          ...n,
          data: {
            ...n.data,
            isMainRoot: true,
            isMindMapRoot: true,
          },
        };
      }
      if (n.data.isMainRoot) {
        return {
          ...n,
          data: {
            ...n.data,
            isMainRoot: false,
          },
        };
      }
      return n;
    }),
  };
}

export function applyThemeToMindMapDocument(
  doc: MindMapDocument,
  theme: MindMapThemeConfig
): MindMapDocument {
  const nextTheme: MindMapThemeConfig = {
    level1: { ...theme.level1 },
    level2: { ...theme.level2 },
    level3Plus: { ...theme.level3Plus },
  };
  return {
    ...doc,
    theme: nextTheme,
    themeCustomized: true,
    nodes: doc.nodes.map((n) => {
      if (n.data.isSummaryNode) return n;
      const depth = getNodeDepthInMindMap(doc, n.id);
      return applyThemeColorForDepth(n, nextTheme, depth, true);
    }),
  };
}

export function setNodeLayoutInMindMapDocument(
  doc: MindMapDocument,
  nodeId: string,
  layout: MindMapLayoutDirection
): MindMapDocument {
  const targetSubtree = new Set(getMindMapSubtreeIds(doc, nodeId, true));
  const updated: MindMapDocument = {
    ...doc,
    defaultLayout: doc.mainRootId === nodeId ? layout : doc.defaultLayout,
    nodes: doc.nodes.map((n) =>
      targetSubtree.has(n.id)
        ? { ...n, data: { ...n.data, mindMapLayout: layout } }
        : n
    ),
  };
  return updated.autoLayout ? layoutMindMapDocument(updated) : updated;
}

export function recomputeCollapseVisibility(
  doc: MindMapDocument
): MindMapDocument {
  const parentMap = new Map<string, string>();
  for (const e of getBranchEdges(doc)) {
    if (!parentMap.has(e.target)) {
      parentMap.set(e.target, e.source);
    }
  }
  const nodeMap = new Map<string, NeuroNode>();
  for (const n of doc.nodes) {
    nodeMap.set(n.id, n);
  }

  const hasCollapsedAncestor = (nid: string): boolean => {
    let curr = parentMap.get(nid);
    const seen = new Set<string>();
    while (curr && !seen.has(curr)) {
      seen.add(curr);
      const pNode = nodeMap.get(curr);
      if (!pNode) break;
      if (pNode.data.mindMapCollapsed) return true;
      curr = parentMap.get(curr);
    }
    return false;
  };

  return {
    ...doc,
    nodes: doc.nodes.map((n) => ({
      ...n,
      hidden: hasCollapsedAncestor(n.id),
    })),
  };
}

export function toggleNodeCollapseInMindMapDocument(
  doc: MindMapDocument,
  nodeId: string
): MindMapDocument {
  const children = getMindMapChildrenIds(doc, nodeId);
  if (children.length === 0) return doc;

  const toggled: MindMapDocument = {
    ...doc,
    nodes: doc.nodes.map((n) =>
      n.id === nodeId
        ? { ...n, data: { ...n.data, mindMapCollapsed: !Boolean(n.data.mindMapCollapsed) } }
        : n
    ),
  };

  const withVisibility = recomputeCollapseVisibility(toggled);
  return withVisibility.autoLayout
    ? layoutMindMapDocument(withVisibility)
    : syncMindMapSummaryNodes(withVisibility);
}

export function nudgeInnerNodesInMindMapDocument(
  doc: MindMapDocument,
  nodeIds: string[],
  dx: number,
  dy: number
): MindMapDocument {
  if ((dx === 0 && dy === 0) || nodeIds.length === 0) return doc;
  const targetSet = new Set(nodeIds);
  let changed = false;
  const nextNodes = doc.nodes.map((n) => {
    if (!targetSet.has(n.id) || isInnerNodeLocked(n)) return n;
    changed = true;
    return {
      ...n,
      position: {
        x: Math.round(n.position.x + dx),
        y: Math.round(n.position.y + dy),
      },
    };
  });
  if (!changed) return doc;
  return syncMindMapSummaryNodes({
    ...doc,
    nodes: nextNodes,
  });
}

export function translateMindMapSubtree(
  doc: MindMapDocument,
  rootNodeId: string,
  dx: number,
  dy: number
): MindMapDocument {
  const ids = new Set(getMindMapSubtreeIds(doc, rootNodeId, true));
  return {
    ...doc,
    nodes: doc.nodes.map((n) =>
      ids.has(n.id)
        ? {
            ...n,
            position: {
              x: Math.round(n.position.x + dx),
              y: Math.round(n.position.y + dy),
            },
          }
        : n
    ),
  };
}

/**
 * The nodes that actually move when a multi-selection is dragged as a group (#110): selected, unlocked
 * nodes that do not already travel inside a selected ancestor's subtree. With Auto Layout ON the tree owns
 * every Branch node, so only parent-less nodes (Floating / root) are movers; with Auto Layout OFF any node is.
 */
export function getMindMapGroupDragRoots(doc: MindMapDocument, nodeIds: string[]): string[] {
  return getMindMapGroupSelectionRoots(doc, nodeIds).filter(
    (id) => !doc.autoLayout || getMindMapParentId(doc, id) === null
  );
}

/**
 * Top-level selected nodes: selected, unlocked nodes with no selected (unlocked) ancestor. Each travels with its
 * own subtree. Independent of Auto Layout (the structural group drop re-parents / detaches Branch nodes too).
 */
function getMindMapGroupSelectionRoots(doc: MindMapDocument, nodeIds: string[]): string[] {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const movable = new Set(
    nodeIds.filter((id) => {
      const n = byId.get(id);
      return Boolean(n) && !isInnerNodeLocked(n!);
    })
  );
  const roots: string[] = [];
  for (const id of movable) {
    let ancestor = getMindMapParentId(doc, id);
    let covered = false;
    const seen = new Set<string>();
    while (ancestor && !seen.has(ancestor)) {
      if (movable.has(ancestor)) {
        covered = true;
        break;
      }
      seen.add(ancestor);
      ancestor = getMindMapParentId(doc, ancestor);
    }
    if (covered) continue;
    roots.push(id);
  }
  return roots;
}

/** Translate a multi-selection as one group, each mover with its subtree. Never re-parents. */
export function translateMindMapNodeGroup(
  doc: MindMapDocument,
  nodeIds: string[],
  dx: number,
  dy: number
): MindMapDocument {
  if (dx === 0 && dy === 0) return doc;
  const roots = getMindMapGroupDragRoots(doc, nodeIds);
  if (roots.length === 0) return doc;
  const moving = new Set<string>();
  for (const id of roots) for (const sid of getMindMapSubtreeIds(doc, id, true)) moving.add(sid);
  const moved = syncMindMapSummaryNodes({
    ...doc,
    nodes: doc.nodes.map((n) =>
      moving.has(n.id)
        ? {
            ...n,
            position: {
              x: Math.round(n.position.x + dx),
              y: Math.round(n.position.y + dy),
            },
          }
        : n
    ),
  });
  return doc.autoLayout ? layoutMindMapDocument(moved) : moved;
}

export type MindMapDragPreviewKind = 'none' | 'swap' | 'attach' | 'detach';

export interface MindMapDragPreview {
  kind: MindMapDragPreviewKind;
  draggedNodeId: string;
  targetNodeId?: string;
  insertIndex?: number;
  previewLine?: { x1: number; y1: number; x2: number; y2: number };
}

function pointToNodeDistance(pt: Point, node: NeuroNode): number {
  const w = node.width ?? node.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
  const h = node.height ?? node.measured?.height ?? 48;
  const clampedX = Math.max(node.position.x, Math.min(pt.x, node.position.x + w));
  const clampedY = Math.max(node.position.y, Math.min(pt.y, node.position.y + h));
  return Math.hypot(pt.x - clampedX, pt.y - clampedY);
}

function boxToNodeDistance(
  pos: Point,
  w: number,
  h: number,
  node: NeuroNode
): number {
  const nw = node.width ?? node.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
  const nh = node.height ?? node.measured?.height ?? 48;
  const dx = Math.max(0, node.position.x - (pos.x + w), pos.x - (node.position.x + nw));
  const dy = Math.max(0, node.position.y - (pos.y + h), pos.y - (node.position.y + nh));
  return Math.hypot(dx, dy);
}

/** Group context (#110): the top-level selected nodes dragged together, plus every selected id. */
interface MindMapDragGroupContext {
  roots: string[];
  selectedIds: Set<string>;
}

export function computeMindMapDragPreview(
  doc: MindMapDocument,
  draggedNodeId: string,
  proposedPosition: Point
): MindMapDragPreview {
  return computeMindMapDragPreviewCore(doc, draggedNodeId, proposedPosition);
}

function computeMindMapDragPreviewCore(
  doc: MindMapDocument,
  draggedNodeId: string,
  proposedPosition: Point,
  group?: MindMapDragGroupContext
): MindMapDragPreview {
  const moving = group ? group.roots : [draggedNodeId];
  const dragged = doc.nodes.find((n) => n.id === draggedNodeId);
  if (
    !dragged ||
    isInnerNodeLocked(dragged) ||
    draggedNodeId === doc.mainRootId ||
    dragged.data.isMainRoot
  ) {
    return { kind: 'none', draggedNodeId };
  }

  const dw = dragged.width ?? dragged.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
  const dh = dragged.height ?? dragged.measured?.height ?? 48;
  const draggedCenter = {
    x: proposedPosition.x + dw / 2,
    y: proposedPosition.y + dh / 2,
  };
  const origCenter = {
    x: dragged.position.x + dw / 2,
    y: dragged.position.y + dh / 2,
  };

  if (Math.hypot(draggedCenter.x - origCenter.x, draggedCenter.y - origCenter.y) < 16) {
    return { kind: 'none', draggedNodeId };
  }

  const subtreeIds = new Set<string>();
  for (const id of moving) for (const sid of getMindMapSubtreeIds(doc, id, true)) subtreeIds.add(sid);
  if (group) for (const id of group.selectedIds) subtreeIds.add(id);
  const parentId = getMindMapParentId(doc, draggedNodeId);
  const siblings = parentId ? getMindMapChildrenIds(doc, parentId) : [];
  // A group can only be re-ordered as one block when every mover shares the same parent
  const sameParent = moving.every((id) => getMindMapParentId(doc, id) === parentId);

  // 1. Sibling swap preview when dragging along sibling axis
  if (parentId && sameParent && siblings.length >= 2) {
    const parent = doc.nodes.find((p) => p.id === parentId);
    const pLayout = parent?.data.mindMapLayout || doc.defaultLayout || 'left-to-right';
    const horizontalSibs = pLayout === 'top-to-bottom' || pLayout === 'bottom-to-top';

    let bestSib: { id: string; dist: number; idx: number; before: boolean } | null = null;
    for (let i = 0; i < siblings.length; i++) {
      const sid = siblings[i];
      if (moving.includes(sid)) continue;
      const sib = doc.nodes.find((n) => n.id === sid);
      if (!sib || sib.hidden) continue;
      const sw = sib.width ?? sib.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
      const sh = sib.height ?? sib.measured?.height ?? 48;
      const scx = sib.position.x + sw / 2;
      const scy = sib.position.y + sh / 2;

      if (horizontalSibs) {
        if (Math.abs(draggedCenter.y - scy) < 56 && Math.abs(draggedCenter.x - scx) < sw / 2 + 44) {
          const dist = Math.hypot(draggedCenter.x - scx, draggedCenter.y - scy);
          if (!bestSib || dist < bestSib.dist) {
            bestSib = { id: sid, dist, idx: i, before: draggedCenter.x <= scx };
          }
        }
      } else {
        if (Math.abs(draggedCenter.x - scx) < 95 && Math.abs(draggedCenter.y - scy) < sh / 2 + 36) {
          const dist = Math.hypot(draggedCenter.x - scx, draggedCenter.y - scy);
          if (!bestSib || dist < bestSib.dist) {
            bestSib = { id: sid, dist, idx: i, before: draggedCenter.y <= scy };
          }
        }
      }
    }

    if (bestSib) {
      // insertIndex is the slot among the siblings that are NOT moving (one node or a whole block)
      const rawInsert = bestSib.before ? bestSib.idx : bestSib.idx + 1;
      const adjusted = siblings.slice(0, rawInsert).filter((sid) => !moving.includes(sid)).length;
      const remaining = siblings.filter((sid) => !moving.includes(sid));
      const block = siblings.filter((sid) => moving.includes(sid));
      const nextOrder = [...remaining.slice(0, adjusted), ...block, ...remaining.slice(adjusted)];
      if (nextOrder.some((sid, i) => sid !== siblings[i])) {
        return {
          kind: 'swap',
          draggedNodeId,
          targetNodeId: bestSib.id,
          insertIndex: adjusted,
        };
      }
    }
  }

  // 2. Attach / Re-parent preview against non-descendant nodes (strictly honoring candidate layout side)
  let bestAttach: { node: NeuroNode; score: number } | null = null;
  for (const cand of doc.nodes) {
    if (
      cand.hidden ||
      subtreeIds.has(cand.id) ||
      (sameParent && cand.id === parentId) ||
      cand.data.isSummaryNode ||
      cand.type === 'diagram' ||
      cand.type === 'mindmap'
    ) {
      continue;
    }
    const cw = cand.width ?? cand.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
    const ch = cand.height ?? cand.measured?.height ?? 48;
    const candCx = cand.position.x + cw / 2;
    const candCy = cand.position.y + ch / 2;
    const relX = draggedCenter.x - candCx;
    const relY = draggedCenter.y - candCy;
    const nx = relX / Math.max(1, cw / 2);
    const ny = relY / Math.max(1, ch / 2);
    const candLayout = cand.data.mindMapLayout || doc.defaultLayout || 'left-to-right';

    let sideEligible = false;
    if (candLayout === 'left-to-right') {
      sideEligible = relX >= 4 && Math.abs(nx) >= Math.abs(ny);
    } else if (candLayout === 'right-to-left') {
      sideEligible = relX <= -4 && Math.abs(nx) >= Math.abs(ny);
    } else if (candLayout === 'top-to-bottom') {
      sideEligible = relY >= 4 && Math.abs(ny) >= Math.abs(nx);
    } else if (candLayout === 'bottom-to-top') {
      sideEligible = relY <= -4 && Math.abs(ny) >= Math.abs(nx);
    } else if (candLayout === 'radial') {
      sideEligible = Math.abs(relX) >= 6 && Math.abs(nx) >= Math.abs(ny);
    }
    if (!sideEligible) continue;

    const centerDist = pointToNodeDistance(draggedCenter, cand);
    const bDist = boxToNodeDistance(proposedPosition, dw, dh, cand);
    if (centerDist <= 95 || bDist <= 42) {
      const dy = Math.abs(relY);
      const dx = Math.abs(relX);
      const alignBias = Math.min(dy, dx);
      const score = bDist * 3 + alignBias + centerDist * 0.25;
      if (!bestAttach || score < bestAttach.score) {
        bestAttach = { node: cand, score };
      }
    }
  }

  if (bestAttach) {
    const cw = bestAttach.node.width ?? bestAttach.node.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
    const ch = bestAttach.node.height ?? bestAttach.node.measured?.height ?? 48;
    return {
      kind: 'attach',
      draggedNodeId,
      targetNodeId: bestAttach.node.id,
      previewLine: {
        x1: bestAttach.node.position.x + cw / 2,
        y1: bestAttach.node.position.y + ch / 2,
        x2: draggedCenter.x,
        y2: draggedCenter.y,
      },
    };
  }

  // 3. Detach to Floating Node when dragged far outside existing parent tree
  // (a group detaches when every mover that has a parent ended up far from that parent)
  const moverParents = moving
    .map((id) => ({ id, parentId: getMindMapParentId(doc, id) }))
    .filter((m) => m.parentId !== null);
  if (moverParents.length > 0) {
    const distFromOrig = Math.hypot(
      draggedCenter.x - origCenter.x,
      draggedCenter.y - origCenter.y
    );
    const dxMove = proposedPosition.x - dragged.position.x;
    const dyMove = proposedPosition.y - dragged.position.y;
    const farFromParents = moverParents.every((m) => {
      const mover = doc.nodes.find((n) => n.id === m.id);
      const parent = doc.nodes.find((p) => p.id === m.parentId);
      if (!mover || !parent) return false;
      const mw = mover.width ?? mover.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
      const mh = mover.height ?? mover.measured?.height ?? 48;
      const c = { x: mover.position.x + dxMove + mw / 2, y: mover.position.y + dyMove + mh / 2 };
      return pointToNodeDistance(c, parent) >= 150;
    });
    if (distFromOrig >= 180 && farFromParents) {
      return {
        kind: 'detach',
        draggedNodeId,
      };
    }
  }

  return { kind: 'none', draggedNodeId };
}

/**
 * Move `movingIds` (children of `parentId`) as ONE contiguous block to slot `insertIndex` among the
 * parent's other children, keeping the block's own relative order. Shared by single-node and group drops.
 */
function reorderSiblingBlock(
  doc: MindMapDocument,
  parentId: string,
  movingIds: string[],
  insertIndex: number
): MindMapDocument {
  const parentBranches = doc.edges.filter(
    (e) => (e.data?.edgeKind || 'branch') !== 'connector' && e.source === parentId
  );
  const blockEdges = parentBranches.filter((e) => movingIds.includes(e.target));
  if (blockEdges.length === 0) return doc;
  const rest = parentBranches.filter((e) => !movingIds.includes(e.target));
  const clampedIdx = Math.max(0, Math.min(rest.length, insertIndex));
  rest.splice(clampedIdx, 0, ...blockEdges);

  let ptr = 0;
  const nextEdges = doc.edges.map((e) => {
    if ((e.data?.edgeKind || 'branch') !== 'connector' && e.source === parentId) {
      return rest[ptr++];
    }
    return e;
  });
  return { ...doc, edges: nextEdges };
}

/**
 * Re-parent `nodeId` (with its subtree) under `targetId`: swap the Branch edge, inherit the target's layout,
 * re-theme by depth. Returns `doc` unchanged for an invalid drop (target inside the subtree). No layout pass.
 */
function attachSubtreeUnderParent(
  doc: MindMapDocument,
  draggedNodeId: string,
  targetId: string
): MindMapDocument {
  const targetParent = doc.nodes.find((n) => n.id === targetId);
  if (!targetParent) return doc;

  // Cycle safety guard
  const subtreeIds = new Set(getMindMapSubtreeIds(doc, draggedNodeId, true));
  if (subtreeIds.has(targetParent.id)) return doc;

  const filteredEdges = doc.edges.filter(
    (e) => !((e.data?.edgeKind || 'branch') !== 'connector' && e.target === draggedNodeId)
  );
  const newBranch: NeuroEdge = {
    id: `mm_e_${targetParent.id}_${draggedNodeId}_${Date.now()}`,
    source: targetParent.id,
    target: draggedNodeId,
    type: 'bezier',
    data: {
      edgeKind: 'branch',
      routingType: 'bezier',
      arrowEnd: false,
    },
  };
  const inheritedLayout = targetParent.data.mindMapLayout || doc.defaultLayout;
  const withEdge: MindMapDocument = {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (n.id === draggedNodeId) {
        return {
          ...n,
          data: {
            ...n.data,
            isFloating: false,
            isMindMapRoot: false,
            isMainRoot: false,
            mindMapLayout: inheritedLayout,
          },
        };
      }
      if (subtreeIds.has(n.id)) {
        return {
          ...n,
          data: { ...n.data, mindMapLayout: inheritedLayout },
        };
      }
      if (n.id === targetParent.id && n.data.mindMapCollapsed) {
        return { ...n, data: { ...n.data, mindMapCollapsed: false } };
      }
      return n;
    }),
    edges: [...filteredEdges, newBranch],
  };
  // Update theme colors on re-attached subtree (preserving user overrides)
  const parentDepth = getNodeDepthInMindMap(withEdge, targetParent.id);
  const themed: MindMapDocument = {
    ...withEdge,
    nodes: withEdge.nodes.map((n) =>
      subtreeIds.has(n.id)
        ? applyThemeColorForDepth(
            n,
            withEdge.theme,
            n.id === draggedNodeId ? parentDepth + 1 : getNodeDepthInMindMap(withEdge, n.id),
            Boolean(withEdge.themeCustomized)
          )
        : n
    ),
  };
  return themed;
}

/** Cut `nodeId` from its parent and make it (with its subtree) a Floating root; positions are untouched. */
function detachSubtreeToFloating(doc: MindMapDocument, draggedNodeId: string): MindMapDocument {
  const subtreeIds = new Set(getMindMapSubtreeIds(doc, draggedNodeId, true));
  let nextDoc: MindMapDocument = {
    ...doc,
    edges: doc.edges.filter(
      (e) => !((e.data?.edgeKind || 'branch') !== 'connector' && e.target === draggedNodeId)
    ),
    nodes: doc.nodes.map((n) => {
      if (n.id !== draggedNodeId) return n;
      const base = {
        ...n,
        data: {
          ...n.data,
          isFloating: true,
          isMindMapRoot: true,
          isMainRoot: false,
        },
      };
      return applyThemeColorForDepth(base, doc.theme, 0, Boolean(doc.themeCustomized));
    }),
  };
  // Re-color descendants starting from depth 1 under newly detached root
  nextDoc = {
    ...nextDoc,
    nodes: nextDoc.nodes.map((n) =>
      subtreeIds.has(n.id) && n.id !== draggedNodeId
        ? applyThemeColorForDepth(
            n,
            nextDoc.theme,
            getNodeDepthInMindMap(nextDoc, n.id),
            Boolean(nextDoc.themeCustomized)
          )
        : n
    ),
  };
  return nextDoc;
}

export function commitMindMapDragDrop(
  doc: MindMapDocument,
  draggedNodeId: string,
  preview: MindMapDragPreview,
  finalPosition?: Point
): MindMapDocument {
  const origNode = doc.nodes.find((n) => n.id === draggedNodeId);
  if (!origNode || isInnerNodeLocked(origNode)) return doc;

  if (preview.kind === 'none') {
    const isRoot = getMindMapParentId(doc, draggedNodeId) === null;
    if (finalPosition && (!doc.autoLayout || isRoot)) {
      const moved = translateMindMapSubtree(
        doc,
        draggedNodeId,
        finalPosition.x - origNode.position.x,
        finalPosition.y - origNode.position.y
      );
      return doc.autoLayout ? layoutMindMapDocument(moved) : moved;
    }
    return doc.autoLayout ? layoutMindMapDocument(doc) : doc;
  }

  // Auto Layout OFF: a structural drop only changes the branch. The dragged node (with its subtree) stays exactly
  // where the pointer released it and nothing else is re-laid out.
  const landFreely = (next: MindMapDocument): MindMapDocument =>
    syncMindMapSummaryNodes(
      finalPosition
        ? translateMindMapSubtree(
            next,
            draggedNodeId,
            finalPosition.x - origNode.position.x,
            finalPosition.y - origNode.position.y
          )
        : next
    );

  if (preview.kind === 'swap' && typeof preview.insertIndex === 'number') {
    const parentId = getMindMapParentId(doc, draggedNodeId);
    if (!parentId) return doc;
    const nextDoc = reorderSiblingBlock(doc, parentId, [draggedNodeId], preview.insertIndex);
    if (nextDoc === doc) return doc;
    return nextDoc.autoLayout ? layoutMindMapDocument(nextDoc) : landFreely(nextDoc);
  }

  if (preview.kind === 'attach' && preview.targetNodeId) {
    const themed = attachSubtreeUnderParent(doc, draggedNodeId, preview.targetNodeId);
    if (themed === doc) return doc;
    const visibleDoc = recomputeCollapseVisibility(themed);
    return visibleDoc.autoLayout ? layoutMindMapDocument(visibleDoc) : landFreely(visibleDoc);
  }

  if (preview.kind === 'detach') {
    let nextDoc = detachSubtreeToFloating(doc, draggedNodeId);
    if (finalPosition) {
      nextDoc = translateMindMapSubtree(
        nextDoc,
        draggedNodeId,
        finalPosition.x - origNode.position.x,
        finalPosition.y - origNode.position.y
      );
    }
    return nextDoc.autoLayout ? layoutMindMapDocument(nextDoc) : syncMindMapSummaryNodes(nextDoc);
  }

  return doc;
}

// ---------------------------------------------------------------------------------------------
// #110 group drag: structural drop (re-parent / re-order block / detach), mirroring single-node drag
// ---------------------------------------------------------------------------------------------

/**
 * The selection roots that take part in structural drops: ordinary tree nodes (shape / text / image), never the
 * Main Root or a Summary node. Ordered the way they appear: siblings keep their sibling order, otherwise top-to-bottom.
 */
export function getMindMapGroupStructuralRoots(doc: MindMapDocument, nodeIds: string[]): string[] {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const roots = getMindMapGroupSelectionRoots(doc, nodeIds).filter((id) => {
    const n = byId.get(id)!;
    return (
      (n.type === 'shape' || n.type === 'text' || n.type === 'image') &&
      !n.data.isSummaryNode &&
      !n.data.isMainRoot &&
      id !== doc.mainRootId
    );
  });
  const visual = [...roots].sort((a, b) => {
    const na = byId.get(a)!;
    const nb = byId.get(b)!;
    return na.position.y - nb.position.y || na.position.x - nb.position.x;
  });
  // within one parent, hand the occupied slots back in true sibling order
  const byParent = new Map<string, string[]>();
  for (const id of visual) {
    const pid = getMindMapParentId(doc, id);
    if (pid) byParent.set(pid, [...(byParent.get(pid) ?? []), id]);
  }
  const queues = new Map<string, string[]>();
  for (const [pid, ids] of byParent) {
    const order = getMindMapChildrenIds(doc, pid);
    queues.set(
      pid,
      [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b))
    );
  }
  return visual.map((id) => {
    const pid = getMindMapParentId(doc, id);
    return pid ? queues.get(pid)!.shift()! : id;
  });
}

function resolveGroupLead(doc: MindMapDocument, roots: string[], anchorId: string): string | null {
  if (roots.length === 0) return null;
  if (roots.includes(anchorId)) return anchorId;
  const owner = roots.find((r) => getMindMapSubtreeIds(doc, r, true).includes(anchorId));
  return owner ?? roots[0];
}

/** Same preview as a single-node drag, computed for the group's lead node (the one under the pointer). */
export function computeMindMapGroupDragPreview(
  doc: MindMapDocument,
  nodeIds: string[],
  anchorId: string,
  dx: number,
  dy: number
): MindMapDragPreview {
  const roots = getMindMapGroupStructuralRoots(doc, nodeIds);
  const leadId = resolveGroupLead(doc, roots, anchorId);
  const lead = leadId ? doc.nodes.find((n) => n.id === leadId) : undefined;
  if (!leadId || !lead) return { kind: 'none', draggedNodeId: anchorId };
  return computeMindMapDragPreviewCore(
    doc,
    leadId,
    { x: Math.round(lead.position.x + dx), y: Math.round(lead.position.y + dy) },
    { roots, selectedIds: new Set(nodeIds) }
  );
}

/** Drop a multi-selection: re-parent, re-order as one block, detach to Floating, or plain move. One doc, one history step. */
export function commitMindMapGroupDragDrop(
  doc: MindMapDocument,
  nodeIds: string[],
  anchorId: string,
  preview: MindMapDragPreview,
  dx: number,
  dy: number
): MindMapDocument {
  const plain = () => translateMindMapNodeGroup(doc, nodeIds, dx, dy);
  const roots = getMindMapGroupStructuralRoots(doc, nodeIds);
  if (preview.kind === 'none' || roots.length === 0) return plain();
  const finish = (next: MindMapDocument) =>
    syncMindMapSummaryNodes(next.autoLayout ? layoutMindMapDocument(next) : next);
  // Auto Layout OFF: a structural drop only changes the branches. Every top-level selected node (with its subtree)
  // stays exactly where the pointer released it, the group keeps its shape and nothing else is re-laid out.
  const travellerIds = (): Set<string> => {
    const ids = new Set<string>();
    for (const id of getMindMapGroupSelectionRoots(doc, nodeIds)) {
      for (const sid of getMindMapSubtreeIds(doc, id, true)) ids.add(sid);
    }
    return ids;
  };
  const shiftTravellers = (next: MindMapDocument): MindMapDocument => {
    const moving = travellerIds();
    return {
      ...next,
      nodes: next.nodes.map((n) =>
        moving.has(n.id)
          ? { ...n, position: { x: Math.round(n.position.x + dx), y: Math.round(n.position.y + dy) } }
          : n
      ),
    };
  };
  const finishStructural = (next: MindMapDocument) => finish(next.autoLayout ? next : shiftTravellers(next));

  if (preview.kind === 'swap' && typeof preview.insertIndex === 'number') {
    const parentId = getMindMapParentId(doc, roots[0]);
    if (!parentId || roots.some((r) => getMindMapParentId(doc, r) !== parentId)) return doc;
    const next = reorderSiblingBlock(doc, parentId, roots, preview.insertIndex);
    return next === doc ? doc : finishStructural(next);
  }

  if (preview.kind === 'attach' && preview.targetNodeId) {
    const targetId = preview.targetNodeId;
    const blocked = new Set<string>(nodeIds);
    for (const r of roots) for (const sid of getMindMapSubtreeIds(doc, r, true)) blocked.add(sid);
    if (blocked.has(targetId)) return doc;
    let next = doc;
    for (const r of roots) next = attachSubtreeUnderParent(next, r, targetId);
    if (next === doc) return doc;
    return finishStructural(recomputeCollapseVisibility(next));
  }

  if (preview.kind === 'detach') {
    // every selection root travels, Floating ones and non-tree ones included (group shape stays the same)
    let next = doc;
    for (const r of roots) {
      if (getMindMapParentId(next, r) !== null) next = detachSubtreeToFloating(next, r);
    }
    return finish(shiftTravellers(next));
  }

  return plain();
}

/** Live drag view of a group drop (never touches the store): the movers follow the pointer over the simulated drop. */
export function computeMindMapGroupLiveDragDocument(
  doc: MindMapDocument,
  nodeIds: string[],
  anchorId: string,
  preview: MindMapDragPreview,
  dx: number,
  dy: number
): MindMapDocument {
  const movers = new Set<string>();
  for (const id of getMindMapGroupSelectionRoots(doc, nodeIds)) {
    for (const sid of getMindMapSubtreeIds(doc, id, true)) movers.add(sid);
  }
  const origPos = new Map(doc.nodes.map((n) => [n.id, n.position]));
  const base =
    preview.kind === 'none'
      ? doc
      : commitMindMapGroupDragDrop(doc, nodeIds, anchorId, preview, dx, dy);
  return syncMindMapSummaryNodes({
    ...base,
    nodes: base.nodes.map((n) => {
      if (!movers.has(n.id)) return n;
      const o = origPos.get(n.id) ?? n.position;
      return { ...n, position: { x: Math.round(o.x + dx), y: Math.round(o.y + dy) } };
    }),
  });
}

/** The group's top-level nodes as they sit after a simulated attach / swap drop: the live "slot" highlights. */
export function getMindMapGroupDragSlotNodes(
  doc: MindMapDocument,
  nodeIds: string[],
  anchorId: string,
  preview: MindMapDragPreview,
  dx: number,
  dy: number
): NeuroNode[] {
  if (preview.kind !== 'attach' && preview.kind !== 'swap') return [];
  if (!doc.autoLayout) return dragTargetNode(doc, preview);
  const committed = commitMindMapGroupDragDrop(doc, nodeIds, anchorId, preview, dx, dy);
  const roots = new Set(getMindMapGroupStructuralRoots(doc, nodeIds));
  return committed.nodes.filter((n) => roots.has(n.id));
}

/**
 * Auto Layout OFF: nothing is re-placed on a drop, so the only preview highlight is the node the drop targets
 * (the new parent for an attach, the sibling it will sit next to for a re-order), exactly where it already is.
 */
function dragTargetNode(doc: MindMapDocument, preview: MindMapDragPreview): NeuroNode[] {
  const target = preview.targetNodeId ? doc.nodes.find((n) => n.id === preview.targetNodeId) : undefined;
  return target ? [target] : [];
}

/** The node(s) the canvas highlights as the preview "slot" of a single-node attach / swap drop. */
export function getMindMapDragSlotNodes(
  doc: MindMapDocument,
  draggedNodeId: string,
  preview: MindMapDragPreview,
  finalPosition: Point
): NeuroNode[] {
  if (preview.kind !== 'attach' && preview.kind !== 'swap') return [];
  if (!doc.autoLayout) return dragTargetNode(doc, preview);
  const committed = commitMindMapDragDrop(doc, draggedNodeId, preview, finalPosition);
  const slot = committed.nodes.find((n) => n.id === draggedNodeId);
  return slot ? [slot] : [];
}

export function computeMindMapLiveDragDocument(
  doc: MindMapDocument,
  draggedNodeId: string,
  preview: MindMapDragPreview,
  proposedPosition: Point
): MindMapDocument {
  const origNode = doc.nodes.find((n) => n.id === draggedNodeId);
  if (!origNode) return doc;

  const subtreeIds = new Set(getMindMapSubtreeIds(doc, draggedNodeId, true));
  const dx = proposedPosition.x - origNode.position.x;
  const dy = proposedPosition.y - origNode.position.y;

  if (preview.kind === 'none') {
    return {
      ...doc,
      nodes: doc.nodes.map((n) =>
        subtreeIds.has(n.id)
          ? {
              ...n,
              position: {
                x: Math.round(n.position.x + dx),
                y: Math.round(n.position.y + dy),
              },
            }
          : n
      ),
    };
  }

  // Simulate committed structural change (swap / attach / detach) without touching Store/Undo
  const simDoc = commitMindMapDragDrop(doc, draggedNodeId, preview, proposedPosition);
  const origPosMap = new Map<string, Point>();
  for (const n of doc.nodes) {
    if (subtreeIds.has(n.id)) {
      origPosMap.set(n.id, n.position);
    }
  }

  return {
    ...simDoc,
    nodes: simDoc.nodes.map((n) => {
      if (!subtreeIds.has(n.id)) return n;
      const origPos = origPosMap.get(n.id) || n.position;
      return {
        ...n,
        position: {
          x: Math.round(origPos.x + dx),
          y: Math.round(origPos.y + dy),
        },
      };
    }),
  };
}

export interface AddMindMapChildOptions {
  label?: string;
  isDark?: boolean;
  type?: NeuroNodeType;
  shapeType?: ShapeType;
  width?: number;
  height?: number;
  data?: Partial<NeuroNodeData>;
}

export function addMindMapChildNode(
  doc: MindMapDocument,
  parentId: string,
  labelOrOptions: string | AddMindMapChildOptions = {}
): { doc: MindMapDocument; nodeId: string } {
  const options: AddMindMapChildOptions =
    typeof labelOrOptions === 'string' ? { label: labelOrOptions } : labelOrOptions;
  const parent = doc.nodes.find((n) => n.id === parentId);
  const startPos = parent
    ? { x: parent.position.x + (parent.width ?? DEFAULT_MINDMAP_NODE_WIDTH) + 56, y: parent.position.y }
    : { x: 240, y: 120 };

  let prepared = doc;
  if (parent?.data.mindMapCollapsed) {
    prepared = recomputeCollapseVisibility({
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === parentId ? { ...n, data: { ...n.data, mindMapCollapsed: false } } : n
      ),
    });
  }

  const resolvedType: NeuroNodeType = options.type || 'shape';
  const res = addNodeToMindMapDocument(prepared, {
    type: resolvedType,
    shapeType: options.shapeType,
    width: options.width,
    height: options.height,
    position: startPos,
    parentId,
    label: options.label ?? (resolvedType === 'shape' ? defaultLabels().subtopic : undefined),
    isDark: options.isDark,
    data: options.data,
  });

  const laidOut = res.doc.autoLayout ? layoutMindMapDocument(res.doc) : res.doc;
  return { doc: laidOut, nodeId: res.nodeId };
}

export function addMindMapSiblingNode(
  doc: MindMapDocument,
  nodeId: string,
  options: { label?: string; isDark?: boolean } = {}
): { doc: MindMapDocument; nodeId: string } {
  const target = doc.nodes.find((n) => n.id === nodeId);
  if (!target) {
    const res = addNodeToMindMapDocument(doc, {
      type: 'shape',
      position: { x: 120, y: 120 },
      label: options.label || defaultLabels().topic,
      isFloating: true,
      isMindMapRoot: true,
      isDark: options.isDark,
    });
    return { doc: res.doc, nodeId: res.nodeId };
  }

  const parentId = getMindMapParentId(doc, nodeId);
  if (!parentId) {
    const res = addNodeToMindMapDocument(doc, {
      type: 'shape',
      position: {
        x: target.position.x,
        y: target.position.y + (target.height ?? 48) + 40,
      },
      label: options.label || defaultLabels().floatingTopic,
      isFloating: true,
      isMindMapRoot: true,
      isDark: options.isDark,
    });
    return {
      doc: res.doc.autoLayout ? layoutMindMapDocument(res.doc) : res.doc,
      nodeId: res.nodeId,
    };
  }

  const added = addNodeToMindMapDocument(doc, {
    type: 'shape',
    position: {
      x: target.position.x,
      y: target.position.y + (target.height ?? 48) + 20,
    },
    parentId,
    label: options.label || defaultLabels().subtopic,
    isDark: options.isDark,
  });

  // Insert the newly added Branch edge right after nodeId's incoming Branch edge for predictable sibling order
  const newEdge = added.edgeId
    ? added.doc.edges.find((e) => e.id === added.edgeId)
    : undefined;
  let reorderedEdges = added.doc.edges;
  if (newEdge) {
    const withoutNew = added.doc.edges.filter((e) => e.id !== newEdge.id);
    const siblingEdgeIdx = withoutNew.findIndex(
      (e) => (e.data?.edgeKind || 'branch') !== 'connector' && e.target === nodeId
    );
    if (siblingEdgeIdx >= 0) {
      withoutNew.splice(siblingEdgeIdx + 1, 0, newEdge);
      reorderedEdges = withoutNew;
    }
  }

  const withOrder = { ...added.doc, edges: reorderedEdges };
  return {
    doc: withOrder.autoLayout ? layoutMindMapDocument(withOrder) : withOrder,
    nodeId: added.nodeId,
  };
}

export function navigateMindMapSelection(
  doc: MindMapDocument,
  currentId: string,
  key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'
): string | null {
  const current = doc.nodes.find((n) => n.id === currentId && !n.hidden);
  if (!current) return null;

  const cw = current.width ?? current.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
  const ch = current.height ?? current.measured?.height ?? 48;
  const cx = current.position.x + cw / 2;
  const cy = current.position.y + ch / 2;

  // Match Page's navigateSelectionDirectionally physical coordinate scoring:
  // Primary pass requires strong primary-axis cone (|secondary| <= |primary| * 1.2),
  // secondary pass falls back to strict half-plane when no node lies inside the primary cone.
  let bestConeId: string | null = null;
  let bestConeDist = Infinity;
  let bestHalfPlaneId: string | null = null;
  let bestHalfPlaneDist = Infinity;

  for (const cand of doc.nodes) {
    if (cand.hidden || cand.id === currentId) continue;
    const kw = cand.width ?? cand.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
    const kh = cand.height ?? cand.measured?.height ?? 48;
    const kx = cand.position.x + kw / 2;
    const ky = cand.position.y + kh / 2;
    const dx = kx - cx;
    const dy = ky - cy;

    let inHalfPlane = false;
    let inCone = false;
    let coneScore = Infinity;
    let halfPlaneScore = Infinity;

    if (key === 'ArrowUp' && dy < -5) {
      inHalfPlane = true;
      halfPlaneScore = Math.abs(dy) * 1.0 + Math.abs(dx) * 2.8;
      if (Math.abs(dx) <= Math.abs(dy) * 1.2) {
        inCone = true;
        coneScore = Math.abs(dy) * 1.0 + Math.abs(dx) * 1.8;
      }
    } else if (key === 'ArrowDown' && dy > 5) {
      inHalfPlane = true;
      halfPlaneScore = Math.abs(dy) * 1.0 + Math.abs(dx) * 2.8;
      if (Math.abs(dx) <= Math.abs(dy) * 1.2) {
        inCone = true;
        coneScore = Math.abs(dy) * 1.0 + Math.abs(dx) * 1.8;
      }
    } else if (key === 'ArrowLeft' && dx < -5) {
      inHalfPlane = true;
      halfPlaneScore = Math.abs(dx) * 1.0 + Math.abs(dy) * 2.8;
      if (Math.abs(dy) <= Math.abs(dx) * 1.2) {
        inCone = true;
        coneScore = Math.abs(dx) * 1.0 + Math.abs(dy) * 1.8;
      }
    } else if (key === 'ArrowRight' && dx > 5) {
      inHalfPlane = true;
      halfPlaneScore = Math.abs(dx) * 1.0 + Math.abs(dy) * 2.8;
      if (Math.abs(dy) <= Math.abs(dx) * 1.2) {
        inCone = true;
        coneScore = Math.abs(dx) * 1.0 + Math.abs(dy) * 1.8;
      }
    }

    if (inCone && coneScore < bestConeDist) {
      bestConeDist = coneScore;
      bestConeId = cand.id;
    }
    if (inHalfPlane && halfPlaneScore < bestHalfPlaneDist) {
      bestHalfPlaneDist = halfPlaneScore;
      bestHalfPlaneId = cand.id;
    }
  }

  return bestConeId ?? bestHalfPlaneId;
}

// ============================================================================
// Ticket #66: Summary Brackets & Independent Boundary Objects
// ============================================================================

export function resolveSiblingSpanSelection(
  doc: MindMapDocument,
  selectedIds: string[],
  minSiblings = 1
): { parentId: string | null; siblingIds: string[] } | null {
  const uniqueIds = Array.from(new Set(selectedIds));
  const validNodes = uniqueIds
    .map((id) => doc.nodes.find((n) => n.id === id && !n.hidden && !n.data.isSummaryNode))
    .filter((n): n is NeuroNode => Boolean(n));

  if (validNodes.length === 0) return null;

  if (validNodes.length === 1) {
    if (minSiblings > 1) return null;
    const onlyId = validNodes[0].id;
    return {
      parentId: getMindMapParentId(doc, onlyId),
      siblingIds: [onlyId],
    };
  }

  // Build root-to-node ancestor paths for every selected node
  const paths: string[][] = validNodes.map((n) => {
    const chain: string[] = [];
    const seen = new Set<string>();
    let cur: string | null = n.id;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      chain.unshift(cur);
      cur = getMindMapParentId(doc, cur);
    }
    return chain;
  });

  // Must belong to the same tree (share the exact same root)
  const rootId = paths[0][0];
  if (!rootId || paths.some((p) => p[0] !== rootId)) {
    return null;
  }

  // Find longest common ancestor prefix across all selected paths
  const minLen = Math.min(...paths.map((p) => p.length));
  let lcaDepth = 0;
  for (let d = 1; d < minLen; d += 1) {
    const candidate = paths[0][d];
    if (paths.every((p) => p[d] === candidate)) {
      lcaDepth = d;
    } else {
      break;
    }
  }
  const lcaId = paths[0][lcaDepth];

  // If the LCA itself is one of the selected nodes, it already encloses all others
  if (validNodes.some((n) => n.id === lcaId)) {
    if (minSiblings > 1) return null;
    return {
      parentId: getMindMapParentId(doc, lcaId),
      siblingIds: [lcaId],
    };
  }

  // Otherwise lift every deeper selected node up to the LCA's direct child layer
  const siblingIds = Array.from(new Set(paths.map((p) => p[lcaDepth + 1])));
  if (siblingIds.length < minSiblings) {
    return null;
  }

  return {
    parentId: lcaId,
    siblingIds,
  };
}

export interface MindMapSummaryBounds {
  contentMinX: number;
  contentMinY: number;
  contentMaxX: number;
  contentMaxY: number;
  side: 'right' | 'left' | 'bottom' | 'top';
  bracketPathD: string;
  tipPoint: Point;
  summaryAnchor: Point;
}

export function computeMindMapSummaryBounds(
  doc: MindMapDocument,
  summary: MindMapSummary
): MindMapSummaryBounds | null {
  const spanNodeIds = new Set<string>();
  for (const sid of summary.siblingIds) {
    for (const id of getMindMapSubtreeIds(doc, sid, true)) {
      spanNodeIds.add(id);
    }
  }

  const visibleSpanNodes = doc.nodes.filter(
    (n) => !n.hidden && spanNodeIds.has(n.id)
  );
  if (visibleSpanNodes.length === 0) return null;

  let contentMinX = Infinity;
  let contentMinY = Infinity;
  let contentMaxX = -Infinity;
  let contentMaxY = -Infinity;

  for (const n of visibleSpanNodes) {
    const nw = n.width ?? n.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
    const nh = n.height ?? n.measured?.height ?? 48;
    contentMinX = Math.min(contentMinX, n.position.x);
    contentMinY = Math.min(contentMinY, n.position.y);
    contentMaxX = Math.max(contentMaxX, n.position.x + nw);
    contentMaxY = Math.max(contentMaxY, n.position.y + nh);
  }

  const parentNode = summary.parentId
    ? doc.nodes.find((n) => n.id === summary.parentId)
    : undefined;
  const parentLayout =
    parentNode?.data.mindMapLayout || doc.defaultLayout || 'left-to-right';

  let side: 'right' | 'left' | 'bottom' | 'top' = 'right';
  if (parentLayout === 'right-to-left') side = 'left';
  else if (parentLayout === 'top-to-bottom') side = 'bottom';
  else if (parentLayout === 'bottom-to-top') side = 'top';
  else if (parentLayout === 'radial' && parentNode) {
    const pCx = parentNode.position.x + (parentNode.width ?? DEFAULT_MINDMAP_NODE_WIDTH) / 2;
    const spanCx = (contentMinX + contentMaxX) / 2;
    side = spanCx < pCx ? 'left' : 'right';
  }

  const summaryNode = summary.summaryNodeId
    ? doc.nodes.find((n) => n.id === summary.summaryNodeId)
    : undefined;
  const sw = summaryNode?.width ?? 150;
  const sh = summaryNode?.height ?? 44;

  if (side === 'right') {
    const bx = contentMaxX + 16;
    const armX = bx + 10;
    const tipX = bx + 22;
    const topY = contentMinY + 4;
    const botY = contentMaxY - 4;
    const midY = (topY + botY) / 2;
    const r = Math.min(6, Math.max(2, (botY - topY) / 4));
    const bracketPathD = `M ${bx} ${topY} L ${armX - r} ${topY} Q ${armX} ${topY} ${armX} ${topY + r} L ${armX} ${botY - r} Q ${armX} ${botY} ${armX - r} ${botY} L ${bx} ${botY} M ${armX} ${midY} L ${tipX} ${midY}`;
    return {
      contentMinX,
      contentMinY,
      contentMaxX,
      contentMaxY,
      side,
      bracketPathD,
      tipPoint: { x: tipX, y: midY },
      summaryAnchor: { x: Math.round(tipX + 12), y: Math.round(midY - sh / 2) },
    };
  }

  if (side === 'left') {
    const bx = contentMinX - 16;
    const armX = bx - 10;
    const tipX = bx - 22;
    const topY = contentMinY + 4;
    const botY = contentMaxY - 4;
    const midY = (topY + botY) / 2;
    const r = Math.min(6, Math.max(2, (botY - topY) / 4));
    const bracketPathD = `M ${bx} ${topY} L ${armX + r} ${topY} Q ${armX} ${topY} ${armX} ${topY + r} L ${armX} ${botY - r} Q ${armX} ${botY} ${armX + r} ${botY} L ${bx} ${botY} M ${armX} ${midY} L ${tipX} ${midY}`;
    return {
      contentMinX,
      contentMinY,
      contentMaxX,
      contentMaxY,
      side,
      bracketPathD,
      tipPoint: { x: tipX, y: midY },
      summaryAnchor: { x: Math.round(tipX - 12 - sw), y: Math.round(midY - sh / 2) },
    };
  }

  if (side === 'bottom') {
    const by = contentMaxY + 16;
    const armY = by + 10;
    const tipY = by + 22;
    const leftX = contentMinX + 4;
    const rightX = contentMaxX - 4;
    const midX = (leftX + rightX) / 2;
    const r = Math.min(6, Math.max(2, (rightX - leftX) / 4));
    const bracketPathD = `M ${leftX} ${by} L ${leftX} ${armY - r} Q ${leftX} ${armY} ${leftX + r} ${armY} L ${rightX - r} ${armY} Q ${rightX} ${armY} ${rightX} ${armY - r} L ${rightX} ${by} M ${midX} ${armY} L ${midX} ${tipY}`;
    return {
      contentMinX,
      contentMinY,
      contentMaxX,
      contentMaxY,
      side,
      bracketPathD,
      tipPoint: { x: midX, y: tipY },
      summaryAnchor: { x: Math.round(midX - sw / 2), y: Math.round(tipY + 12) },
    };
  }

  // top
  const by = contentMinY - 16;
  const armY = by - 10;
  const tipY = by - 22;
  const leftX = contentMinX + 4;
  const rightX = contentMaxX - 4;
  const midX = (leftX + rightX) / 2;
  const r = Math.min(6, Math.max(2, (rightX - leftX) / 4));
  const bracketPathD = `M ${leftX} ${by} L ${leftX} ${armY + r} Q ${leftX} ${armY} ${leftX + r} ${armY} L ${rightX - r} ${armY} Q ${rightX} ${armY} ${rightX} ${armY + r} L ${rightX} ${by} M ${midX} ${armY} L ${midX} ${tipY}`;
  return {
    contentMinX,
    contentMinY,
    contentMaxX,
    contentMaxY,
    side,
    bracketPathD,
    tipPoint: { x: midX, y: tipY },
    summaryAnchor: { x: Math.round(midX - sw / 2), y: Math.round(tipY - 12 - sh) },
  };
}

export interface MindMapBoundaryBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function computeMindMapBoundaryBounds(
  doc: MindMapDocument,
  boundary: MindMapBoundary
): MindMapBoundaryBounds | null {
  const spanIds = new Set<string>();
  for (const sid of boundary.siblingIds) {
    for (const id of getMindMapSubtreeIds(doc, sid, true)) {
      spanIds.add(id);
    }
  }
  const visibleNodes = doc.nodes.filter((n) => !n.hidden && spanIds.has(n.id));
  if (visibleNodes.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of visibleNodes) {
    const nw = n.width ?? n.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
    const nh = n.height ?? n.measured?.height ?? 48;
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + nw);
    maxY = Math.max(maxY, n.position.y + nh);
  }

  const padX = 16;
  const padBottom = 16;
  const padTop = 16;

  return {
    x: Math.round(minX - padX),
    y: Math.round(minY - padTop),
    width: Math.round(maxX - minX + padX * 2),
    height: Math.round(maxY - minY + padTop + padBottom),
  };
}

export function syncMindMapSummaryNodes(doc: MindMapDocument): MindMapDocument {
  if (!doc.summaries || doc.summaries.length === 0) return doc;
  let updatedDoc = doc;

  for (const s of doc.summaries) {
    const bounds = computeMindMapSummaryBounds(updatedDoc, s);
    if (!s.summaryNodeId) continue;

    if (!bounds) {
      // Hide summary node if all spanned siblings became hidden
      updatedDoc = {
        ...updatedDoc,
        nodes: updatedDoc.nodes.map((n) =>
          n.id === s.summaryNodeId ? { ...n, hidden: true } : n
        ),
      };
      continue;
    }

    const oldNode = updatedDoc.nodes.find((n) => n.id === s.summaryNodeId);
    if (!oldNode) continue;

    const dx = bounds.summaryAnchor.x - oldNode.position.x;
    const dy = bounds.summaryAnchor.y - oldNode.position.y;
    const subtreeIds = new Set(getMindMapSubtreeIds(updatedDoc, s.summaryNodeId, true));
    const sideDir: MindMapLayoutDirection =
      bounds.side === 'left'
        ? 'right-to-left'
        : bounds.side === 'bottom'
        ? 'top-to-bottom'
        : bounds.side === 'top'
        ? 'bottom-to-top'
        : 'left-to-right';

    updatedDoc = {
      ...updatedDoc,
      nodes: updatedDoc.nodes.map((n) => {
        if (n.id === s.summaryNodeId) {
          return {
            ...n,
            hidden: false,
            position: { ...bounds.summaryAnchor },
            data: { ...n.data, mindMapLayout: sideDir },
          };
        }
        if (subtreeIds.has(n.id)) {
          return {
            ...n,
            position: {
              x: Math.round(n.position.x + dx),
              y: Math.round(n.position.y + dy),
            },
          };
        }
        return n;
      }),
    };
  }

  return updatedDoc;
}

export function addSummaryToMindMapDocument(
  doc: MindMapDocument,
  selectedIds: string[],
  label = defaultLabels().summary
): { doc: MindMapDocument; summaryId: string; summaryNodeId: string } | null {
  const span = resolveSiblingSpanSelection(doc, selectedIds, 1);
  if (!span) return null;

  const summaryId = `mm_sum_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const summaryNodeId = `mm_sumnode_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const tempSummary: MindMapSummary = {
    id: summaryId,
    parentId: span.parentId,
    siblingIds: span.siblingIds,
    summaryNodeId,
    label,
  };

  const bounds = computeMindMapSummaryBounds(doc, tempSummary);
  const anchor = bounds?.summaryAnchor || { x: 420, y: 120 };
  const sideDir: MindMapLayoutDirection =
    bounds?.side === 'left'
      ? 'right-to-left'
      : bounds?.side === 'bottom'
      ? 'top-to-bottom'
      : bounds?.side === 'top'
      ? 'bottom-to-top'
      : 'left-to-right';

  const summaryNode: NeuroNode = {
    id: summaryNodeId,
    type: 'shape',
    position: anchor,
    width: 150,
    height: 44,
    locked: false,
    data: {
      label,
      shapeType: 'rounded',
      isSummaryNode: true,
      summaryId,
      mindMapLayout: sideDir,
      backgroundColor: '#f5f3ff',
      borderColor: '#7c3aed',
      color: '#4c1d95',
      borderWidth: 1.5,
      fontSize: 13,
      fontWeight: 'bold',
      textAlign: 'center',
    },
  };

  const nextDoc: MindMapDocument = {
    ...doc,
    nodes: [...doc.nodes, summaryNode],
    summaries: [...doc.summaries, tempSummary],
  };

  return {
    summaryId,
    summaryNodeId,
    doc: syncMindMapSummaryNodes(nextDoc),
  };
}

export function assignNodeToSummaryInMindMapDocument(
  doc: MindMapDocument,
  summaryId: string,
  nodeId: string
): MindMapDocument {
  const summary = doc.summaries.find((s) => s.id === summaryId);
  const candidate = doc.nodes.find((n) => n.id === nodeId);
  if (!summary || !candidate) return doc;
  if (summary.siblingIds.includes(nodeId)) return doc;
  if (nodeId === doc.mainRootId || candidate.data.isMainRoot || candidate.data.isSummaryNode) {
    return doc;
  }
  const candidateSubtree = new Set(getMindMapSubtreeIds(doc, nodeId, true));
  if (summary.siblingIds.some((sid) => candidateSubtree.has(sid))) {
    return doc;
  }

  const oldSummaryNodeId = summary.summaryNodeId;

  // Detach incoming Branch edge if candidate came from elsewhere
  const nextEdges = doc.edges.filter(
    (e) => !((e.data?.edgeKind || 'branch') !== 'connector' && e.target === nodeId)
  );

  const nextNodes = doc.nodes
    .filter((n) => n.id !== oldSummaryNodeId || oldSummaryNodeId === nodeId)
    .map((n) =>
      n.id === nodeId
        ? {
            ...n,
            data: {
              ...n.data,
              isSummaryNode: true,
              isFloating: false,
              isMindMapRoot: false,
              isMainRoot: false,
              summaryId,
            },
          }
        : n
    );

  const nextSummaries = doc.summaries.map((s) =>
    s.id === summaryId
      ? { ...s, summaryNodeId: nodeId, label: candidate.data.label }
      : s
  );

  const nextDoc = {
    ...doc,
    nodes: nextNodes,
    edges: nextEdges,
    summaries: nextSummaries,
  };
  return syncMindMapSummaryNodes(nextDoc.autoLayout ? layoutMindMapDocument(nextDoc) : nextDoc);
}

export function addBoundaryToMindMapDocument(
  doc: MindMapDocument,
  selectedIds: string[],
  title?: string
): { doc: MindMapDocument; boundaryId: string } | null {
  const span = resolveSiblingSpanSelection(doc, selectedIds, 1);
  if (!span) return null;

  const boundaryId = `mm_bnd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const newBoundary: MindMapBoundary = {
    id: boundaryId,
    parentId: span.parentId,
    siblingIds: span.siblingIds,
    title,
    style: {
      backgroundColor: 'transparent',
      borderColor: '#6366f1',
      borderStyle: 'dashed',
      borderWidth: 1.5,
    },
  };

  const nextDoc: MindMapDocument = {
    ...doc,
    boundaries: [...doc.boundaries, newBoundary],
  };
  return {
    boundaryId,
    doc: nextDoc.autoLayout ? layoutMindMapDocument(nextDoc) : nextDoc,
  };
}

export function updateBoundaryInMindMapDocument(
  doc: MindMapDocument,
  boundaryId: string,
  patch: {
    title?: string;
    titleStyle?: MindMapBoundaryTitleStyle;
    style?: Partial<NodeStyle>;
  }
): MindMapDocument {
  let changed = false;
  let titleChanged = false;
  const nextBoundaries = doc.boundaries.map((b) => {
    if (b.id !== boundaryId) return b;
    changed = true;
    const hasTitlePatch = 'title' in patch;
    const normalizedTitle =
      hasTitlePatch && typeof patch.title === 'string'
        ? patch.title.trim() || undefined
        : hasTitlePatch
        ? undefined
        : b.title;
    if (hasTitlePatch && normalizedTitle !== b.title) {
      titleChanged = true;
    }
    const nextTitleStyle: MindMapBoundaryTitleStyle | undefined = patch.titleStyle
      ? {
          ...b.titleStyle,
          ...patch.titleStyle,
          ...(patch.titleStyle.fontSize !== undefined
            ? {
                fontSize: Number.isFinite(patch.titleStyle.fontSize)
                  ? Math.min(72, Math.max(10, Math.round(patch.titleStyle.fontSize)))
                  : b.titleStyle?.fontSize,
              }
            : {}),
        }
      : b.titleStyle;
    return {
      ...b,
      title: normalizedTitle,
      titleStyle: nextTitleStyle,
      style: patch.style ? { ...b.style, ...patch.style } : b.style,
    };
  });
  if (!changed) return doc;
  const nextDoc = { ...doc, boundaries: nextBoundaries };
  return titleChanged && nextDoc.autoLayout
    ? layoutMindMapDocument(nextDoc)
    : nextDoc;
}

/**
 * Resolves which siblings under `parentId` are covered by a dragged preview rect
 * along the layout's sibling-stacking axis (Y for horizontal trees, X for vertical trees).
 */
export function resolveSpanSiblingsFromBounds(
  doc: MindMapDocument,
  parentId: string | null,
  currentSiblingIds: string[],
  previewRect: { x: number; y: number; width: number; height: number }
): string[] {
  const candidateIds = parentId
    ? getMindMapChildrenIds(doc, parentId)
    : doc.nodes
        .filter((n) => !n.hidden && !n.data.isSummaryNode && !getMindMapParentId(doc, n.id))
        .map((n) => n.id);

  const visibleCandidates = candidateIds.filter((id) => {
    const n = doc.nodes.find((it) => it.id === id);
    return Boolean(n && !n.hidden && !n.data.isSummaryNode);
  });
  if (visibleCandidates.length === 0) return currentSiblingIds;

  const parentNode = parentId ? doc.nodes.find((n) => n.id === parentId) : undefined;
  const layoutDir =
    parentNode?.data.mindMapLayout || doc.defaultLayout || 'left-to-right';
  const useHorizontalAxis =
    layoutDir === 'top-to-bottom' || layoutDir === 'bottom-to-top';

  const rMin = useHorizontalAxis ? previewRect.x : previewRect.y;
  const rMax = useHorizontalAxis
    ? previewRect.x + previewRect.width
    : previewRect.y + previewRect.height;
  const rMid = (rMin + rMax) / 2;

  const matched: string[] = [];
  let closestId: string | null = null;
  let closestDist = Infinity;

  for (const sid of visibleCandidates) {
    const subIds = getMindMapSubtreeIds(doc, sid, true);
    let sMin = Infinity;
    let sMax = -Infinity;
    for (const id of subIds) {
      const n = doc.nodes.find((it) => it.id === id && !it.hidden);
      if (!n) continue;
      const nw = n.width ?? n.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
      const nh = n.height ?? n.measured?.height ?? 48;
      if (useHorizontalAxis) {
        sMin = Math.min(sMin, n.position.x);
        sMax = Math.max(sMax, n.position.x + nw);
      } else {
        sMin = Math.min(sMin, n.position.y);
        sMax = Math.max(sMax, n.position.y + nh);
      }
    }
    if (sMin === Infinity) continue;
    if (sMax >= rMin && sMin <= rMax) {
      matched.push(sid);
    }
    const dist = Math.abs((sMin + sMax) / 2 - rMid);
    if (dist < closestDist) {
      closestDist = dist;
      closestId = sid;
    }
  }

  if (matched.length > 0) return matched;
  if (closestId) return [closestId];
  return currentSiblingIds;
}

export function updateSummarySpanInMindMapDocument(
  doc: MindMapDocument,
  summaryId: string,
  previewRect: { x: number; y: number; width: number; height: number }
): MindMapDocument {
  const sum = doc.summaries.find((s) => s.id === summaryId);
  if (!sum) return doc;
  const nextSiblingIds = resolveSpanSiblingsFromBounds(
    doc,
    sum.parentId,
    sum.siblingIds,
    previewRect
  );
  if (
    nextSiblingIds.length === sum.siblingIds.length &&
    nextSiblingIds.every((id, idx) => id === sum.siblingIds[idx])
  ) {
    return doc;
  }
  const nextSummaries = doc.summaries.map((s) =>
    s.id === summaryId ? { ...s, siblingIds: nextSiblingIds } : s
  );
  return syncMindMapSummaryNodes({ ...doc, summaries: nextSummaries });
}

export function updateBoundarySpanInMindMapDocument(
  doc: MindMapDocument,
  boundaryId: string,
  previewRect: { x: number; y: number; width: number; height: number }
): MindMapDocument {
  const bnd = doc.boundaries.find((b) => b.id === boundaryId);
  if (!bnd) return doc;
  const nextSiblingIds = resolveSpanSiblingsFromBounds(
    doc,
    bnd.parentId,
    bnd.siblingIds,
    previewRect
  );
  if (
    nextSiblingIds.length === bnd.siblingIds.length &&
    nextSiblingIds.every((id, idx) => id === bnd.siblingIds[idx])
  ) {
    return doc;
  }
  const nextBoundaries = doc.boundaries.map((b) =>
    b.id === boundaryId ? { ...b, siblingIds: nextSiblingIds } : b
  );
  const nextDoc = { ...doc, boundaries: nextBoundaries };
  return nextDoc.autoLayout ? layoutMindMapDocument(nextDoc) : nextDoc;
}

export interface MindMapEdgePathGeometry {
  pathD: string;
  labelX: number;
  labelY: number;
  polyline?: Point[];
  p1?: Point;
  p2?: Point;
  sourceSide?: MindMapPortSide;
  targetSide?: MindMapPortSide;
}

export type MindMapPortSide = 'top' | 'right' | 'bottom' | 'left';

export interface MindMapPortOptions {
  sourceHandle?: string | null;
  targetHandle?: string | null;
  isBranch?: boolean;
  branchLayout?: MindMapLayoutDirection;
  strokeWidth?: number;
}

function normalizePortSide(val: string | null | undefined): MindMapPortSide | null {
  if (val === 'top' || val === 'right' || val === 'bottom' || val === 'left') {
    return val;
  }
  return null;
}

function getPortPointOnSide(
  node: NeuroNode,
  side: MindMapPortSide
): { x: number; y: number } {
  const w = node.width ?? node.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
  const h = node.height ?? node.measured?.height ?? 48;
  const cx = node.position.x + w / 2;
  const cy = node.position.y + h / 2;
  if (side === 'right') return { x: node.position.x + w, y: cy };
  if (side === 'left') return { x: node.position.x, y: cy };
  if (side === 'bottom') return { x: cx, y: node.position.y + h };
  return { x: cx, y: node.position.y };
}

export function computeNodePortPoint(
  node: NeuroNode,
  other: NeuroNode,
  options?: MindMapPortOptions
): {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  dx: number;
  dy: number;
  sourceSide: MindMapPortSide;
  targetSide: MindMapPortSide;
} {
  const sw = node.width ?? node.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
  const sh = node.height ?? node.measured?.height ?? 48;
  const tw = other.width ?? other.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
  const th = other.height ?? other.measured?.height ?? 48;

  const scx = node.position.x + sw / 2;
  const scy = node.position.y + sh / 2;
  const tcx = other.position.x + tw / 2;
  const tcy = other.position.y + th / 2;

  const dx = tcx - scx;
  const dy = tcy - scy;

  const autoSide = (isSource: boolean): MindMapPortSide => {
    if (Math.abs(dx) >= Math.abs(dy)) {
      return isSource ? (dx >= 0 ? 'right' : 'left') : dx >= 0 ? 'left' : 'right';
    }
    return isSource ? (dy >= 0 ? 'bottom' : 'top') : dy >= 0 ? 'top' : 'bottom';
  };

  let sourceSide: MindMapPortSide;
  let targetSide: MindMapPortSide;

  const isSelfLoop = node.id === other.id;

  if (options?.isBranch && options?.branchLayout) {
    const layout = options.branchLayout;
    if (layout === 'left-to-right') {
      sourceSide = 'right';
      targetSide = 'left';
    } else if (layout === 'right-to-left') {
      sourceSide = 'left';
      targetSide = 'right';
    } else if (layout === 'top-to-bottom') {
      sourceSide = 'bottom';
      targetSide = 'top';
    } else if (layout === 'bottom-to-top') {
      sourceSide = 'top';
      targetSide = 'bottom';
    } else {
      // radial strictly uses left/right sides
      sourceSide = dx >= 0 ? 'right' : 'left';
      targetSide = dx >= 0 ? 'left' : 'right';
    }
  } else if (isSelfLoop) {
    sourceSide = normalizePortSide(options?.sourceHandle) ?? 'right';
    const fallbackAdj: Record<MindMapPortSide, MindMapPortSide> = {
      right: 'top',
      top: 'left',
      left: 'bottom',
      bottom: 'right',
    };
    targetSide = normalizePortSide(options?.targetHandle) ?? fallbackAdj[sourceSide];
  } else {
    sourceSide = normalizePortSide(options?.sourceHandle) ?? autoSide(true);
    targetSide = normalizePortSide(options?.targetHandle) ?? autoSide(false);
  }

  let sp = getPortPointOnSide(node, sourceSide);
  let tp = getPortPointOnSide(other, targetSide);

  if (isSelfLoop && sourceSide === targetSide) {
    if (sourceSide === 'left' || sourceSide === 'right') {
      const offset = Math.min(10, sh * 0.25);
      sp = { x: sp.x, y: scy - offset };
      tp = { x: tp.x, y: scy + offset };
    } else {
      const offset = Math.min(10, sw * 0.25);
      sp = { x: scx - offset, y: sp.y };
      tp = { x: scx + offset, y: tp.y };
    }
  }

  return {
    sx: sp.x,
    sy: sp.y,
    tx: tp.x,
    ty: tp.y,
    dx,
    dy,
    sourceSide,
    targetSide,
  };
}

interface StepRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function segmentIntersectsRect(a: Point, b: Point, r: StepRect): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  // Strict interior overlap (touching boundary does not count as collision)
  return maxX > r.x + 1 && minX < r.x + r.w - 1 && maxY > r.y + 1 && minY < r.y + r.h - 1;
}

function simplifyOrthogonalPoints(pts: Point[]): Point[] {
  const deduped: Point[] = [];
  for (const p of pts) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.5) {
      deduped.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
    }
  }
  const out: Point[] = [];
  for (const p of deduped) {
    while (out.length >= 2) {
      const a = out[out.length - 2];
      const b = out[out.length - 1];
      const colinearX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - p.x) < 0.5;
      const colinearY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - p.y) < 0.5;
      if (colinearX || colinearY) {
        out.pop();
      } else {
        break;
      }
    }
    out.push(p);
  }
  return out;
}

function portNormal(side: MindMapPortSide): Point {
  if (side === 'right') return { x: 1, y: 0 };
  if (side === 'left') return { x: -1, y: 0 };
  if (side === 'bottom') return { x: 0, y: 1 };
  return { x: 0, y: -1 };
}

function buildRoundedOrthogonalPathD(pts: Point[], radius = 8): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;

  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    const r = Math.min(radius, len1 / 2, len2 / 2);
    if (r >= 1 && len1 > 0 && len2 > 0) {
      const enterX = curr.x - (v1x / len1) * r;
      const enterY = curr.y - (v1y / len1) * r;
      const exitX = curr.x + (v2x / len2) * r;
      const exitY = curr.y + (v2y / len2) * r;
      d += ` L ${enterX} ${enterY} Q ${curr.x} ${curr.y} ${exitX} ${exitY}`;
    } else {
      d += ` L ${curr.x} ${curr.y}`;
    }
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

function computeOrthogonalStepPoints(
  sx: number,
  sy: number,
  sourceSide: MindMapPortSide,
  tx: number,
  ty: number,
  targetSide: MindMapPortSide,
  sourceBox: StepRect,
  targetBox: StepRect,
  obstacles: StepRect[],
  stubPx = 24
): Point[] {
  const nS = portNormal(sourceSide);
  const nT = portNormal(targetSide);
  const allBoxes = [sourceBox, targetBox, ...obstacles];

  const isCollisionFree = (pts: Point[]): boolean => {
    for (let i = 0; i < pts.length - 1; i += 1) {
      for (const box of allBoxes) {
        if (segmentIntersectsRect(pts[i], pts[i + 1], box)) {
          return false;
        }
      }
    }
    return true;
  };

  // 0-bend straight line if aligned and opposite facing
  if (nS.x === -nT.x && nS.y === -nT.y) {
    if (nS.x !== 0 && Math.abs(sy - ty) < 1 && (tx - sx) * nS.x > 0) {
      const straight = [{ x: sx, y: sy }, { x: tx, y: ty }];
      if (isCollisionFree(straight)) return straight;
    }
    if (nS.y !== 0 && Math.abs(sx - tx) < 1 && (ty - sy) * nS.y > 0) {
      const straight = [{ x: sx, y: sy }, { x: tx, y: ty }];
      if (isCollisionFree(straight)) return straight;
    }
  }

  // 1-bend L-shape if perpendicular and target lies in forward quadrant
  if (nS.x * nT.x + nS.y * nT.y === 0) {
    if (nS.x !== 0 && (tx - sx) * nS.x >= 4 && (sy - ty) * nT.y >= 4) {
      const lPts = [{ x: sx, y: sy }, { x: tx, y: sy }, { x: tx, y: ty }];
      if (isCollisionFree(lPts)) return lPts;
    }
    if (nS.y !== 0 && (ty - sy) * nS.y >= 4 && (sx - tx) * nT.x >= 4) {
      const lPts = [{ x: sx, y: sy }, { x: sx, y: ty }, { x: tx, y: ty }];
      if (isCollisionFree(lPts)) return lPts;
    }
  }

  // General 2–5 bend routing preserving perpendicular exit/entry stubs
  const STUB = stubPx;
  const p1: Point = { x: sx + nS.x * STUB, y: sy + nS.y * STUB };
  const p2: Point = { x: tx + nT.x * STUB, y: ty + nT.y * STUB };

  const outerPad = Math.max(24, STUB + 4);
  const xChannels = new Set<number>([
    p1.x,
    p2.x,
    (p1.x + p2.x) / 2,
    Math.min(sourceBox.x, targetBox.x) - outerPad,
    Math.max(sourceBox.x + sourceBox.w, targetBox.x + targetBox.w) + outerPad,
  ]);
  const yChannels = new Set<number>([
    p1.y,
    p2.y,
    (p1.y + p2.y) / 2,
    Math.min(sourceBox.y, targetBox.y) - outerPad,
    Math.max(sourceBox.y + sourceBox.h, targetBox.y + targetBox.h) + outerPad,
  ]);
  for (const ob of obstacles) {
    xChannels.add(ob.x - 16);
    xChannels.add(ob.x + ob.w + 16);
    yChannels.add(ob.y - 16);
    yChannels.add(ob.y + ob.h + 16);
  }

  const candidates: Point[][] = [];
  // Direct 1-segment / 2-segment / 3-segment bridges between p1 and p2
  candidates.push([
    { x: sx, y: sy },
    p1,
    { x: p2.x, y: p1.y },
    p2,
    { x: tx, y: ty },
  ]);
  candidates.push([
    { x: sx, y: sy },
    p1,
    { x: p1.x, y: p2.y },
    p2,
    { x: tx, y: ty },
  ]);
  for (const mx of xChannels) {
    candidates.push([
      { x: sx, y: sy },
      p1,
      { x: mx, y: p1.y },
      { x: mx, y: p2.y },
      p2,
      { x: tx, y: ty },
    ]);
  }
  for (const my of yChannels) {
    candidates.push([
      { x: sx, y: sy },
      p1,
      { x: p1.x, y: my },
      { x: p2.x, y: my },
      p2,
      { x: tx, y: ty },
    ]);
  }

  let bestPts: Point[] = simplifyOrthogonalPoints(candidates[0]);
  let bestScore = Infinity;

  for (const raw of candidates) {
    const pts = simplifyOrthogonalPoints(raw);
    if (pts.length < 2) continue;
    // Verify first segment exits along nS and last segment enters opposite nT
    const firstDx = pts[1].x - pts[0].x;
    const firstDy = pts[1].y - pts[0].y;
    const exitsCorrectly =
      firstDx * nS.x + firstDy * nS.y >= STUB - 0.5 &&
      Math.abs(firstDx * nS.y - firstDy * nS.x) < 0.5;
    const last = pts[pts.length - 1];
    const prevLast = pts[pts.length - 2];
    const lastDx = last.x - prevLast.x;
    const lastDy = last.y - prevLast.y;
    const entersCorrectly =
      lastDx * -nT.x + lastDy * -nT.y >= STUB - 0.5 &&
      Math.abs(lastDx * -nT.y - lastDy * -nT.x) < 0.5;
    if (!exitsCorrectly || !entersCorrectly) continue;

    let collisions = 0;
    let length = 0;
    for (let i = 0; i < pts.length - 1; i += 1) {
      length += Math.abs(pts[i + 1].x - pts[i].x) + Math.abs(pts[i + 1].y - pts[i].y);
      for (const box of allBoxes) {
        if (segmentIntersectsRect(pts[i], pts[i + 1], box)) {
          collisions += 1;
        }
      }
    }
    const bends = Math.max(0, pts.length - 2);
    const bendPenalty = bends > 5 ? 50000 : bends * 1000;
    const score = collisions * 100000 + bendPenalty + length;
    if (score < bestScore) {
      bestScore = score;
      bestPts = pts;
    }
  }

  return bestPts;
}

export function buildMindMapEdgePath(
  source: NeuroNode,
  target: NeuroNode,
  routingType: EdgeRoutingType | undefined,
  portOptions?: MindMapPortOptions,
  allNodes?: NeuroNode[],
  edgeData?: NeuroEdgeData & { label?: string }
): MindMapEdgePathGeometry {
  const { sx, sy, tx, ty, dx, dy, sourceSide, targetSide } = computeNodePortPoint(
    source,
    target,
    portOptions
  );

  // For MindMap internal connectors (`isBranch === false`), use the exact Page graphRoutingEngine
  if (!portOptions?.isBranch) {
    const srcW = source.width ?? source.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
    const srcH = source.height ?? source.measured?.height ?? 48;
    const tgtW = target.width ?? target.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH;
    const tgtH = target.height ?? target.measured?.height ?? 48;

    const p1: Point = edgeData?.sourceAnchor
      ? resolvePerimeterAnchorPoint(
          { x: source.position.x, y: source.position.y, width: srcW, height: srcH },
          edgeData.sourceAnchor
        )
      : { x: sx, y: sy };
    const p2: Point = edgeData?.targetAnchor
      ? resolvePerimeterAnchorPoint(
          { x: target.position.x, y: target.position.y, width: tgtW, height: tgtH },
          edgeData.targetAnchor
        )
      : { x: tx, y: ty };

    const effSourceSide: MindMapPortSide = edgeData?.sourceAnchor?.side ?? sourceSide;
    const effTargetSide: MindMapPortSide = edgeData?.targetAnchor?.side ?? targetSide;
    const resolvedRouting: EdgeRoutingType =
      source.id === target.id ? 'smoothstep' : routingType || 'smoothstep';

    const obstacles = (allNodes && allNodes.length > 0 ? allNodes : [source, target])
      .filter((n) => !n.hidden && n.type !== 'frame')
      .map((n) => ({
        x: n.position.x,
        y: n.position.y,
        width: n.width ?? n.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH,
        height: n.height ?? n.measured?.height ?? 48,
      }));

    const stubPx = Math.max(20, Math.ceil((portOptions?.strokeWidth ?? 2) * 9 + 6));
    const geo = buildConnectorGeometryPath({
      p1,
      p2,
      sourceSide: effSourceSide,
      targetSide: effTargetSide,
      routingType: resolvedRouting,
      geometry: edgeData?.geometry,
      borderRadius: 8,
      stubLen: stubPx,
      obstacles,
    });

    let pathD = geo.path;
    if (!pathD) {
      if (resolvedRouting === 'straight') {
        pathD = `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
      } else {
        const c1 = edgeData?.geometry?.controlPoint1 ?? getBezierControlOffset(p1, p2, effSourceSide);
        const c2 = edgeData?.geometry?.controlPoint2 ?? getBezierControlOffset(p2, p1, effTargetSide);
        pathD = `M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`;
      }
    }

    const effectiveT =
      typeof edgeData?.labelT === 'number'
        ? Math.min(1, Math.max(0, edgeData.labelT))
        : 0.5;
    const labelPlacement = edgeData?.labelPlacement || 'on-line';
    const fontSize = edgeData?.labelStyle?.fontSize ?? 11;
    const labelSize = estimateConnectorLabelSize(edgeData?.label || '', fontSize);
    const labelPt = computeLabelPositionWithPlacement(
      geo.polyline,
      effectiveT,
      labelPlacement,
      { ...labelSize, gap: 10 }
    );

    return {
      pathD,
      labelX: labelPt.x,
      labelY: labelPt.y,
      polyline: geo.polyline,
      p1,
      p2,
      sourceSide: effSourceSide,
      targetSide: effTargetSide,
    };
  }

  const labelX = (sx + tx) / 2;
  const labelY = (sy + ty) / 2;
  const horizontalExit = sourceSide === 'left' || sourceSide === 'right';

  if (routingType === 'straight' && source.id !== target.id) {
    return {
      pathD: `M ${sx} ${sy} L ${tx} ${ty}`,
      labelX,
      labelY,
    };
  }

  if (routingType === 'smoothstep' || source.id === target.id) {
    const toBox = (n: NeuroNode): StepRect => ({
      x: n.position.x,
      y: n.position.y,
      w: n.width ?? n.measured?.width ?? DEFAULT_MINDMAP_NODE_WIDTH,
      h: n.height ?? n.measured?.height ?? 48,
    });
    const sourceBox = toBox(source);
    const targetBox = toBox(target);
    const obstacles = (allNodes || [])
      .filter((n) => !n.hidden && n.id !== source.id && n.id !== target.id)
      .map(toBox);
    const stubPx = Math.max(20, Math.ceil((portOptions?.strokeWidth ?? 2) * 9 + 6));
    const pts = computeOrthogonalStepPoints(
      sx,
      sy,
      sourceSide,
      tx,
      ty,
      targetSide,
      sourceBox,
      targetBox,
      obstacles,
      stubPx
    );
    const midIdx = Math.floor(pts.length / 2);
    const midPt =
      pts.length >= 2
        ? {
            x: (pts[midIdx - 1].x + pts[midIdx].x) / 2,
            y: (pts[midIdx - 1].y + pts[midIdx].y) / 2,
          }
        : { x: labelX, y: labelY };
    return {
      pathD: buildRoundedOrthogonalPathD(pts, 8),
      labelX: midPt.x,
      labelY: midPt.y,
    };
  }

  if (horizontalExit) {
    const offset = Math.max(32, Math.abs(tx - sx) * 0.45);
    const sign = sourceSide === 'right' ? 1 : -1;
    const c1x = sx + sign * offset;
    const c2x = tx - (dx >= 0 ? offset : -offset);
    return {
      pathD: `M ${sx} ${sy} C ${c1x} ${sy}, ${c2x} ${ty}, ${tx} ${ty}`,
      labelX,
      labelY,
    };
  }

  const offsetY = Math.max(28, Math.abs(ty - sy) * 0.45);
  const signY = sourceSide === 'bottom' ? 1 : -1;
  const c1y = sy + signY * offsetY;
  const c2y = ty - (dy >= 0 ? offsetY : -offsetY);
  return {
    pathD: `M ${sx} ${sy} C ${sx} ${c1y}, ${tx} ${c2y}, ${tx} ${ty}`,
    labelX,
    labelY,
  };
}

export interface MindMapMarqueeSelectionResult {
  nodeIds: string[];
  edgeIds: string[];
}

export function computeMindMapMarqueeSelection(
  doc: MindMapDocument,
  worldStart: Point,
  worldEnd: Point,
  options?: { additiveNodeIds?: string[]; additiveEdgeIds?: string[] }
): MindMapMarqueeSelectionResult {
  const minX = Math.min(worldStart.x, worldEnd.x);
  const maxX = Math.max(worldStart.x, worldEnd.x);
  const minY = Math.min(worldStart.y, worldEnd.y);
  const maxY = Math.max(worldStart.y, worldEnd.y);

  const visibleNodeIds = new Set<string>();
  const selectedNodeSet = new Set<string>();

  for (const n of doc.nodes) {
    if (n.hidden) continue;
    visibleNodeIds.add(n.id);
    const w =
      n.width ??
      n.measured?.width ??
      (n.type === 'mindmap'
        ? 380
        : n.type === 'diagram'
        ? 300
        : n.type === 'image'
        ? 220
        : n.type === 'text'
        ? 170
        : 156);
    const h =
      n.height ??
      n.measured?.height ??
      (n.type === 'mindmap'
        ? 260
        : n.type === 'diagram'
        ? 220
        : n.type === 'image'
        ? 160
        : n.type === 'text'
        ? 44
        : 48);

    const intersects =
      n.position.x <= maxX &&
      n.position.x + w >= minX &&
      n.position.y <= maxY &&
      n.position.y + h >= minY;
    if (intersects) {
      selectedNodeSet.add(n.id);
    }
  }

  for (const id of options?.additiveNodeIds || []) {
    if (visibleNodeIds.has(id)) {
      selectedNodeSet.add(id);
    }
  }

  const selectedEdgeSet = new Set<string>();
  for (const edge of doc.edges) {
    if (edge.data?.edgeKind !== 'connector') continue;
    if (selectedNodeSet.has(edge.source) && selectedNodeSet.has(edge.target)) {
      selectedEdgeSet.add(edge.id);
    }
  }

  for (const edgeId of options?.additiveEdgeIds || []) {
    if (doc.edges.some((e) => e.id === edgeId && e.data?.edgeKind === 'connector')) {
      selectedEdgeSet.add(edgeId);
    }
  }

  return {
    nodeIds: Array.from(selectedNodeSet),
    edgeIds: Array.from(selectedEdgeSet),
  };
}

