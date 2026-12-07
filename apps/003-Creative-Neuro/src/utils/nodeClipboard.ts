/**
 * Creative-Neuro Node Copy / Paste (#99): pure serialize / deserialize, paste placement and
 * cross-type conversion between Page, Diagram and MindMap.
 * Path: src/utils/nodeClipboard.ts
 *
 * No store, no DOM, no clipboard access: callers pass plain nodes / edges and receive plans.
 * The system clipboard carries `JSON.stringify(NodeClipboardPayload)`; the versioned `kind` marker
 * is how this App tells its own payload from foreign text (and from the Page clipboard payload).
 */

import type {
  MermaidDiagramType,
  MindMapDocument,
  NeuroEdge,
  NeuroNode,
  NeuroNodeType,
  Point,
} from '../types/index.ts';
import { isNodeTypeInMermaidScope } from '../engine/mermaid/scope.ts';
import {
  getBranchEdges,
  getMindMapSubtreeIds,
  layoutMindMapDocument,
  recomputeCollapseVisibility,
} from '../engine/mindmap/mindmapDocumentEngine.ts';
import { applyFrameDropContainmentToList, resolveAbsoluteNodePos } from './frameContainment.ts';

export const NODE_CLIPBOARD_KIND = 'creative-neuro/nodes' as const;
export const NODE_CLIPBOARD_VERSION = 1 as const;

/** Where the copied objects came from: a Page / Diagram scope ('canvas') or a MindMap document. */
export type NodeClipboardOrigin = 'canvas' | 'mindmap';

export interface NodeClipboardPayload {
  kind: typeof NODE_CLIPBOARD_KIND;
  version: typeof NODE_CLIPBOARD_VERSION;
  origin: NodeClipboardOrigin;
  /** Canvas origin: roots are absolute, descendants of a copied Frame stay Frame-relative. MindMap origin: all absolute. */
  nodes: NeuroNode[];
  edges: NeuroEdge[];
  copiedAt: number;
}

export interface SkippedType {
  type: string;
  count: number;
}

export type CanvasPasteTarget =
  | { kind: 'page' }
  | { kind: 'diagram'; pureMermaidType?: MermaidDiagramType | null };

export interface CanvasPastePlan {
  /** New objects (fresh ids). Roots first-level are in `rootIds`; descendants keep Frame-relative positions. */
  nodes: NeuroNode[];
  edges: NeuroEdge[];
  rootIds: string[];
  /** Existing objects that changed because a pasted object landed on them (an adopting Frame that grew). */
  updatedExisting: NeuroNode[];
  skipped: SkippedType[];
}

/** Which container a clipboard operation addresses. */
export type NodeClipScope =
  | { kind: 'page' }
  | { kind: 'diagram'; path: string[] }
  | { kind: 'mindmap'; path: string[]; parentId?: string | null };

export interface NodeClipPasteOutcome {
  /** Ids of the pasted top-level objects (these become the selection). */
  nodeIds: string[];
  /** Everything that was pasted (roots and descendants). */
  pastedCount: number;
  skipped: SkippedType[];
}

export interface MindMapPastePlan {
  nodes: NeuroNode[];
  edges: NeuroEdge[];
  /** Pasted nodes without a parent inside the clip (they attach to the selected node or float). */
  rootIds: string[];
  skipped: SkippedType[];
}

const DEFAULT_W = 160;
const DEFAULT_H = 60;
/** Gap between a parent and a pasted child when Auto Layout is off (matches addMindMapChildNode). */
const MM_CHILD_GAP = 56;

let idCounter = 0;
function freshId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now()}-${idCounter}-${Math.random().toString(36).slice(2, 6)}`;
}

function sizeOf(n: NeuroNode): { w: number; h: number } {
  return {
    w: n.width ?? n.size?.width ?? n.measured?.width ?? DEFAULT_W,
    h: n.height ?? n.size?.height ?? n.measured?.height ?? DEFAULT_H,
  };
}

function cleanNode(node: NeuroNode): NeuroNode {
  const cloned: NeuroNode = structuredClone(node);
  delete cloned.selected;
  delete cloned.dragging;
  delete cloned.measured;
  return cloned;
}

function bounds(nodes: NeuroNode[], pos: (n: NeuroNode) => Point): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    const p = pos(n);
    const { w, h } = sizeOf(n);
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + w);
    maxY = Math.max(maxY, p.y + h);
  }
  return { minX, minY, maxX, maxY };
}

function tallySkipped(counts: Map<string, number>): SkippedType[] {
  return [...counts.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => a.type.localeCompare(b.type));
}

// ================================================================================================
// Build (copy)
// ================================================================================================

/** The selection plus every descendant of a selected Frame (descendants are implicitly selected). */
export function expandWithFrameDescendants(nodes: NeuroNode[], selectedIds: string[]): Set<string> {
  const ids = new Set(selectedIds.filter((id) => nodes.some((n) => n.id === id)));
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of nodes) {
      if (n.parentId && ids.has(n.parentId) && !ids.has(n.id)) {
        ids.add(n.id);
        grew = true;
      }
    }
  }
  return ids;
}

/** Page / Diagram copy: Frame descendants included, only Connectors with both ends copied. */
export function buildCanvasClip(
  nodes: NeuroNode[],
  edges: NeuroEdge[],
  selectedIds: string[],
  now: number = Date.now()
): NodeClipboardPayload | null {
  const ids = expandWithFrameDescendants(nodes, selectedIds);
  if (ids.size === 0) return null;
  const byId: Record<string, NeuroNode> = {};
  for (const n of nodes) byId[n.id] = n;

  const clipNodes: NeuroNode[] = [];
  for (const n of nodes) {
    if (!ids.has(n.id)) continue;
    const c = cleanNode(n);
    if (c.parentId && !ids.has(c.parentId)) {
      // The copied object lives inside a Frame that is not part of the copy: store it absolute
      c.position = resolveAbsoluteNodePos(n, byId);
      delete c.parentId;
      delete c.extent;
    }
    clipNodes.push(c);
  }
  const clipEdges = edges
    .filter((e) => ids.has(e.source) && ids.has(e.target))
    .map((e) => structuredClone(e));
  return {
    kind: NODE_CLIPBOARD_KIND,
    version: NODE_CLIPBOARD_VERSION,
    origin: 'canvas',
    nodes: clipNodes,
    edges: clipEdges,
    copiedAt: now,
  };
}

/** MindMap copy: always the selected nodes with all of their descendants (Summary nodes excluded). */
export function buildMindMapClip(
  doc: MindMapDocument,
  selectedIds: string[],
  now: number = Date.now()
): NodeClipboardPayload | null {
  const ids = new Set<string>();
  for (const id of selectedIds) {
    if (!doc.nodes.some((n) => n.id === id)) continue;
    for (const sub of getMindMapSubtreeIds(doc, id, true)) ids.add(sub);
  }
  for (const id of [...ids]) {
    const n = doc.nodes.find((x) => x.id === id);
    if (n?.data?.isSummaryNode) ids.delete(id);
  }
  if (ids.size === 0) return null;
  const clipNodes = doc.nodes.filter((n) => ids.has(n.id)).map(cleanNode);
  const clipEdges = doc.edges
    .filter((e) => ids.has(e.source) && ids.has(e.target))
    .map((e) => structuredClone(e));
  return {
    kind: NODE_CLIPBOARD_KIND,
    version: NODE_CLIPBOARD_VERSION,
    origin: 'mindmap',
    nodes: clipNodes,
    edges: clipEdges,
    copiedAt: now,
  };
}

// ================================================================================================
// Serialize / deserialize
// ================================================================================================

export function serializeNodeClip(payload: NodeClipboardPayload): string {
  return JSON.stringify(payload);
}

/** Returns the payload only for this App's own, current-version marker; anything else is `null`. */
export function parseNodeClip(text: string | null | undefined): NodeClipboardPayload | null {
  if (!text || typeof text !== 'string') return null;
  if (!text.includes(NODE_CLIPBOARD_KIND)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const c = parsed as Partial<NodeClipboardPayload>;
  if (c.kind !== NODE_CLIPBOARD_KIND || c.version !== NODE_CLIPBOARD_VERSION) return null;
  if (c.origin !== 'canvas' && c.origin !== 'mindmap') return null;
  if (!Array.isArray(c.nodes) || !Array.isArray(c.edges)) return null;
  if (c.nodes.length === 0) return null;
  return c as NodeClipboardPayload;
}

// ================================================================================================
// Notices
// ================================================================================================

/** Human-readable result for the visible toast; `null` when everything was pasted without skipping. */
export function describePasteNotice(pastedCount: number, skipped: SkippedType[]): string | null {
  if (skipped.length === 0) return pastedCount > 0 ? null : 'Nothing to paste';
  const list = skipped.map((s) => `${s.type} x${s.count}`).join(', ');
  if (pastedCount === 0) return `Nothing pasted: unsupported here (${list})`;
  return `Pasted ${pastedCount} object${pastedCount === 1 ? '' : 's'}; skipped unsupported (${list})`;
}

// ================================================================================================
// Paste into a Page / Diagram
// ================================================================================================

function isSupportedOnCanvas(type: NeuroNodeType, target: CanvasPasteTarget): boolean {
  if (target.kind === 'page') return true;
  if (type === 'pageCard') return false; // a Page card navigates between Pages; Page-only
  if (target.pureMermaidType) return isNodeTypeInMermaidScope(type, target.pureMermaidType);
  return true;
}

const MINDMAP_ONLY_DATA_KEYS = [
  'isMindMapRoot',
  'isMainRoot',
  'isFloating',
  'isSummaryNode',
  'summaryId',
  'mindMapLayout',
  'mindMapCollapsed',
  'mindMapStyleOverrides',
] as const;

/** MindMap objects as generic canvas objects: absolute, parent -> child Branch becomes a directed Connector. */
function mindMapClipToCanvas(clip: NodeClipboardPayload): { nodes: NeuroNode[]; edges: NeuroEdge[] } {
  const nodes = clip.nodes.map((n) => {
    const c = structuredClone(n);
    for (const key of MINDMAP_ONLY_DATA_KEYS) delete c.data[key];
    delete c.hidden;
    delete c.parentId;
    delete c.extent;
    return c;
  });
  const edges = clip.edges.map((e) => {
    const c = structuredClone(e);
    const kind = c.data?.edgeKind;
    const routing = (c.data?.routingType ?? (c.type && c.type !== 'default' ? c.type : 'smoothstep')) as NonNullable<NeuroEdge['data']>['routingType'];
    c.type = (routing ?? 'smoothstep') as NeuroEdge['type'];
    c.data = { ...c.data, routingType: routing };
    delete c.data!.edgeKind;
    if (kind !== 'connector') c.data!.arrowEnd = true; // Branch has a clear direction: parent -> child
    return c;
  });
  return { nodes, edges };
}

/**
 * Plans a paste into a Page / Diagram: skips unsupported types (reported), assigns fresh ids, centres
 * the bounding box on `anchor`, stacks above `existing`, and lets the roots join an expanded Frame
 * under the anchor (Frame-relative position, Z-Order above the Frame, Frame auto-growth).
 */
export function planCanvasPaste(
  clip: NodeClipboardPayload,
  target: CanvasPasteTarget,
  anchor: Point,
  existing: NeuroNode[]
): CanvasPastePlan {
  const source =
    clip.origin === 'mindmap'
      ? mindMapClipToCanvas(clip)
      : { nodes: clip.nodes.map((n) => structuredClone(n)), edges: clip.edges.map((e) => structuredClone(e)) };

  const srcById: Record<string, NeuroNode> = {};
  for (const n of source.nodes) srcById[n.id] = n;
  const absOf = (n: NeuroNode): Point => resolveAbsoluteNodePos(n, srcById);

  const skippedCounts = new Map<string, number>();
  const kept = source.nodes.filter((n) => {
    const ok = isSupportedOnCanvas(n.type, target);
    if (!ok) skippedCounts.set(n.type, (skippedCounts.get(n.type) ?? 0) + 1);
    return ok;
  });
  const keptIds = new Set(kept.map((n) => n.id));

  // Re-root: a kept object whose parent was skipped (or is absent) becomes a root at its absolute position
  for (const n of kept) {
    if (n.parentId && !keptIds.has(n.parentId)) {
      n.position = absOf(srcById[n.id]);
      delete n.parentId;
      delete n.extent;
    }
  }
  // absOf must see the original parents, so positions were read from `srcById` copies above
  const roots = kept.filter((n) => !n.parentId);

  const idMap = new Map<string, string>();
  const groupMap = new Map<string, string>();
  for (const n of kept) {
    idMap.set(n.id, freshId('node'));
    const gid = n.groupId || n.data?.groupId;
    if (gid && !groupMap.has(gid)) groupMap.set(gid, freshId('group'));
  }

  const maxExistingZ = existing.reduce((m, n) => Math.max(m, n.zIndex ?? 0), 0);
  const minClipZ = kept.reduce((m, n) => Math.min(m, n.zIndex ?? 1), Infinity);
  const zShift = maxExistingZ + 1 - (Number.isFinite(minClipZ) ? minClipZ : 1);

  const rootBounds = roots.length > 0 ? bounds(roots, (n) => n.position) : null;
  const dx = rootBounds ? anchor.x - (rootBounds.minX + rootBounds.maxX) / 2 : 0;
  const dy = rootBounds ? anchor.y - (rootBounds.minY + rootBounds.maxY) / 2 : 0;

  const created: NeuroNode[] = kept.map((n) => {
    const c = n;
    c.id = idMap.get(n.id)!;
    if (c.parentId) c.parentId = idMap.get(c.parentId);
    else c.position = { x: n.position.x + dx, y: n.position.y + dy };
    const gid = c.groupId || c.data?.groupId;
    if (gid) {
      const g = groupMap.get(gid)!;
      if (c.groupId) c.groupId = g;
      if (c.data?.groupId) c.data.groupId = g;
    }
    delete c.data.mermaidId; // re-allocated by the target Diagram
    delete c.data.isFocused;
    c.zIndex = (n.zIndex ?? 1) + zShift;
    return c;
  });

  const edges: NeuroEdge[] = [];
  for (const e of source.edges) {
    const s = idMap.get(e.source);
    const t = idMap.get(e.target);
    if (!s || !t) continue;
    const c = structuredClone(e);
    c.id = freshId('edge');
    c.source = s;
    c.target = t;
    if (c.data) delete c.data.jumpPoints;
    edges.push(c);
  }

  // Frame containment: each root alone against the existing objects, so pasted roots never adopt each other
  const rootIdSet = new Set(created.filter((n) => !n.parentId).map((n) => n.id));
  const childrenOf = new Map<string, NeuroNode[]>();
  for (const n of created) {
    if (n.parentId) childrenOf.set(n.parentId, [...(childrenOf.get(n.parentId) ?? []), n]);
  }
  let context = existing;
  const placedRoots: NeuroNode[] = [];
  for (const root of created.filter((n) => rootIdSet.has(n.id))) {
    const beforeZ = root.zIndex ?? 1;
    const result = applyFrameDropContainmentToList([...context, root], [root.id]);
    const placed = result.find((n) => n.id === root.id)!;
    context = result.filter((n) => n.id !== root.id);
    placedRoots.push(placed);
    const raise = (placed.zIndex ?? 1) - beforeZ;
    if (raise > 0) {
      const lift = (parentId: string) => {
        for (const kid of childrenOf.get(parentId) ?? []) {
          kid.zIndex = (kid.zIndex ?? 1) + raise;
          lift(kid.id);
        }
      };
      lift(root.id);
    }
  }

  const placedById = new Map(placedRoots.map((p) => [p.id, p]));
  const finalNodes = created.map((n) => placedById.get(n.id) ?? n);

  const originalById = new Map(existing.map((n) => [n.id, n]));
  const updatedExisting = context.filter((n) => {
    const o = originalById.get(n.id);
    return Boolean(o) && (o!.width !== n.width || o!.height !== n.height);
  });

  return {
    nodes: finalNodes,
    edges,
    rootIds: finalNodes.filter((n) => rootIdSet.has(n.id)).map((n) => n.id),
    updatedExisting,
    skipped: tallySkipped(skippedCounts),
  };
}

// ================================================================================================
// Paste into a MindMap
// ================================================================================================

const MINDMAP_CARRIED_CANVAS_TYPES: ReadonlyArray<NeuroNodeType> = ['text', 'shape'];

function newBranchEdge(source: string, target: string): NeuroEdge {
  return {
    id: freshId('mm_e'),
    source,
    target,
    type: 'bezier',
    data: { edgeKind: 'branch', routingType: 'bezier', arrowEnd: false },
  };
}

/** True when `edges` over `ids` form a forest (each node has at most one parent, no cycle, no self loop). */
function formsForest(ids: Set<string>, edges: NeuroEdge[]): boolean {
  const parentOf = new Map<string, string>();
  for (const e of edges) {
    if (e.source === e.target) return false;
    if (parentOf.has(e.target)) return false;
    parentOf.set(e.target, e.source);
  }
  for (const id of ids) {
    const seen = new Set<string>();
    let cur: string | undefined = id;
    while (cur) {
      if (seen.has(cur)) return false;
      seen.add(cur);
      cur = parentOf.get(cur);
    }
  }
  return true;
}

/**
 * Plans a paste into a MindMap. MindMap clips keep their tree; Page / Diagram clips carry only Text
 * and Shape (others skipped and reported) and their Connectors only when they form a tree.
 */
export function planMindMapPaste(clip: NodeClipboardPayload): MindMapPastePlan {
  const skippedCounts = new Map<string, number>();
  let nodes: NeuroNode[];
  let edges: NeuroEdge[];

  if (clip.origin === 'mindmap') {
    nodes = clip.nodes.map((n) => structuredClone(n));
    edges = clip.edges.map((e) => structuredClone(e));
  } else {
    const byId: Record<string, NeuroNode> = {};
    for (const n of clip.nodes) byId[n.id] = n;
    nodes = [];
    for (const n of clip.nodes) {
      if (!MINDMAP_CARRIED_CANVAS_TYPES.includes(n.type)) {
        // A skipped Frame / Line etc. only drops itself; its Text / Shape children are still carried
        skippedCounts.set(n.type, (skippedCounts.get(n.type) ?? 0) + 1);
        continue;
      }
      const c = structuredClone(n);
      c.position = resolveAbsoluteNodePos(n, byId);
      delete c.parentId;
      delete c.extent;
      delete c.zIndex;
      delete c.groupId;
      delete c.data.groupId;
      delete c.data.mermaidId;
      nodes.push(c);
    }
    const carried = new Set(nodes.map((n) => n.id));
    const connectors = clip.edges.filter((e) => carried.has(e.source) && carried.has(e.target));
    edges = formsForest(carried, connectors)
      ? connectors.map((e) => newBranchEdge(e.source, e.target))
      : [];
  }

  const idMap = new Map<string, string>();
  for (const n of nodes) idMap.set(n.id, freshId('mm_n'));
  const mappedEdges: NeuroEdge[] = [];
  for (const e of edges) {
    const s = idMap.get(e.source);
    const t = idMap.get(e.target);
    if (!s || !t) continue;
    mappedEdges.push({ ...e, id: freshId('mm_e'), source: s, target: t });
  }
  const mappedNodes = nodes.map((n) => {
    n.id = idMap.get(n.id)!;
    delete n.data.summaryId;
    return n;
  });

  const hasParent = new Set(
    mappedEdges.filter((e) => (e.data?.edgeKind || 'branch') !== 'connector').map((e) => e.target)
  );
  return {
    nodes: mappedNodes,
    edges: mappedEdges,
    rootIds: mappedNodes.filter((n) => !hasParent.has(n.id)).map((n) => n.id),
    skipped: tallySkipped(skippedCounts),
  };
}

/**
 * Applies a MindMap paste plan to a document: the plan's roots become children of `parentId` (the
 * selected node, expanded if collapsed) or Floating nodes centred on `anchor`; re-runs Auto Layout
 * when it is on. Returns a new document.
 */
export function applyMindMapPaste(
  doc: MindMapDocument,
  plan: MindMapPastePlan,
  parentId: string | null,
  anchor: Point
): MindMapDocument {
  if (plan.nodes.length === 0) return doc;
  const parent = parentId ? doc.nodes.find((n) => n.id === parentId) : undefined;
  const rootSet = new Set(plan.rootIds);
  const nodes = plan.nodes.map((n) => structuredClone(n));
  const rb = bounds(nodes.filter((n) => rootSet.has(n.id)), (n) => n.position);

  let dx: number;
  let dy: number;
  if (parent) {
    const { w } = sizeOf(parent);
    dx = parent.position.x + w + MM_CHILD_GAP - rb.minX;
    dy = parent.position.y - rb.minY;
  } else {
    const ab = bounds(nodes, (n) => n.position);
    dx = anchor.x - (ab.minX + ab.maxX) / 2;
    dy = anchor.y - (ab.minY + ab.maxY) / 2;
  }

  for (const n of nodes) {
    n.position = { x: n.position.x + dx, y: n.position.y + dy };
    n.data.isMainRoot = false;
    if (rootSet.has(n.id)) {
      n.data.isMindMapRoot = !parent;
      n.data.isFloating = !parent;
      if (parent) n.data.mindMapLayout = parent.data.mindMapLayout ?? doc.defaultLayout;
    } else {
      n.data.isMindMapRoot = false;
      n.data.isFloating = false;
    }
  }

  const attachEdges = parent
    ? plan.rootIds.map((rid) => newBranchEdge(parent.id, rid))
    : [];

  let next: MindMapDocument = {
    ...doc,
    nodes: [
      ...doc.nodes.map((n) =>
        parent && n.id === parent.id && n.data.mindMapCollapsed
          ? { ...n, data: { ...n.data, mindMapCollapsed: false } }
          : n
      ),
      ...nodes,
    ],
    edges: [...doc.edges, ...plan.edges.map((e) => structuredClone(e)), ...attachEdges],
  };
  next = recomputeCollapseVisibility(next);
  return next.autoLayout ? layoutMindMapDocument(next) : next;
}

/** Centre of the copied objects' bounding box (Duplicate pastes next to the original). */
export function clipCenter(clip: NodeClipboardPayload): Point {
  const roots = clip.nodes.filter((n) => !n.parentId);
  const b = bounds(roots.length > 0 ? roots : clip.nodes, (n) => n.position);
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

/** Parent shared by every top-level node of a MindMap clip (`null` when they differ or are Floating). */
export function sharedMindMapParent(doc: MindMapDocument, clip: NodeClipboardPayload): string | null {
  const ids = new Set(clip.nodes.map((n) => n.id));
  const branches = getBranchEdges(doc);
  const rootParents = new Set<string | null>();
  for (const n of clip.nodes) {
    if (branches.some((e) => e.target === n.id && ids.has(e.source))) continue; // not a top-level node
    rootParents.add(branches.find((e) => e.target === n.id)?.source ?? null);
  }
  return rootParents.size === 1 ? [...rootParents][0] : null;
}
