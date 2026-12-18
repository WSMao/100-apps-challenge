/**
 * Creative-Neuro Diagram Document Engine
 * Path: src/engine/diagram/diagramDocumentEngine.ts
 *
 * Pure functions for creating and managing isolated DiagramDocument containers
 * and their independent viewport math.
 */

import { defaultLabels } from '../defaultLabels.ts';
import type {
  DiagramDocument,
  NeuroEdge,
  DiagramViewport,
  NeuroNode,
  NeuroNodeData,
  NeuroNodeType,
  Point,
} from '../../types/index.ts';
import {
  computeMindMapViewportForFit,
  computeMindMapWheelViewport,
  createDefaultMindMapDocument,
  type MindMapWheelEventInput,
} from '../mindmap/mindmapDocumentEngine.ts';
import { calculateElkLayoutSync } from '../layout/elkEngine.ts';
import { resolveNewNodeDefaults } from '../interaction/nodeDefaults.ts';
import { SPACING_PRESETS, applyEdgeRouting, flattenNestedCoordinates } from './diagramPipeline.ts';

export type DiagramWheelEventInput = MindMapWheelEventInput;

export function createDefaultDiagramDocument(
  options: Partial<DiagramDocument> = {}
): DiagramDocument {
  return {
    nodes: options.nodes ? [...options.nodes] : [],
    edges: options.edges ? [...options.edges] : [],
    viewport: options.viewport ? { ...options.viewport } : { x: 0, y: 0, zoom: 1 },
    mode: options.mode ?? 'editing',
    diagramOrientation: options.diagramOrientation ?? 'TB',
    continuousLayout: options.continuousLayout ?? false,
    floatingLayout: options.floatingLayout === 'gather' ? 'gather' : 'leave',
    lineJumpsEnabled: options.lineJumpsEnabled ?? false,
    connectorRouting: options.connectorRouting ?? 'smoothstep',
    layoutSpacing: options.layoutSpacing ?? 'normal',
    mermaidPanelOpen: options.mermaidPanelOpen ?? false,
    pureMermaidMode: options.pureMermaidMode ?? false,
    mermaidType: options.mermaidType ?? 'flowchart',
    mermaidCode: options.mermaidCode ?? 'flowchart TB\n',
    mermaidSyncEnabled: options.mermaidSyncEnabled ?? false,
    ...(options.mermaidFileName ? { mermaidFileName: options.mermaidFileName } : {}),
  };
}

export function createStandaloneDiagramPayload(
  position: Point,
  _isDark = false,
  options: Partial<DiagramDocument> = {}
) {
  const doc = createDefaultDiagramDocument(options);
  return {
    type: 'diagram' as const,
    position,
    width: 520,
    height: 340,
    locked: false,
    data: {
      label: defaultLabels().untitledDiagram,
      title: defaultLabels().untitledDiagram,
      locked: false,
      backgroundColor: 'transparent',
      borderColor: 'transparent',
      diagramMode: 'embedded' as const,
      diagramKind: 'flowchart' as const,
      diagramOrientation: doc.diagramOrientation,
      continuousLayout: doc.continuousLayout,
      mermaidCode: doc.mermaidCode,
      diagram: doc,
    },
  };
}

export function computeDiagramViewportForFit(
  nodes: NeuroNode[],
  frameWidth: number,
  frameHeight: number,
  padding = 24
): DiagramViewport {
  return computeMindMapViewportForFit(nodes, frameWidth, frameHeight, padding);
}

export function computeDiagramWheelViewport(
  viewport: DiagramViewport,
  input: DiagramWheelEventInput
): DiagramViewport {
  return computeMindMapWheelViewport(viewport, input);
}

export function resolveDiagramByPath(
  nodes: Record<string, NeuroNode>,
  diagramPath: string[]
): { hostNode: NeuroNode; doc: DiagramDocument } | null {
  if (!diagramPath || diagramPath.length === 0) return null;
  const rootNode = nodes[diagramPath[0]];
  if (!rootNode || rootNode.type !== 'diagram') return null;

  let currentHost: NeuroNode = rootNode;
  let currentDoc: DiagramDocument =
    rootNode.data.diagram || createDefaultDiagramDocument();

  for (let i = 1; i < diagramPath.length; i += 1) {
    const segId = diagramPath[i];
    const nested = currentDoc.nodes.find(
      (n) => n.id === segId && n.type === 'diagram'
    );
    if (!nested) return null;
    currentHost = nested;
    currentDoc = nested.data.diagram || createDefaultDiagramDocument();
  }

  return { hostNode: currentHost, doc: currentDoc };
}

/**
 * The Diagram path currently open in Focus: the full (possibly nested) `focusedDiagramPath` when it
 * is consistent with `focusedDiagramId` and resolves, otherwise just `[focusedDiagramId]`.
 * `null` when no Diagram is focused.
 */
export function resolveFocusedDiagramPath(state: {
  nodes: Record<string, NeuroNode>;
  focusedDiagramId: string | null;
  focusedDiagramPath?: string[];
}): string[] | null {
  const id = state.focusedDiagramId;
  if (!id || state.nodes[id]?.type !== 'diagram') return null;
  const path = state.focusedDiagramPath;
  if (path && path.length > 0 && path[0] === id && resolveDiagramByPath(state.nodes, path)) {
    return [...path];
  }
  return [id];
}

export function resolveActiveEditingDiagramPath(state: {
  nodes: Record<string, NeuroNode>;
  selectedNodeIds: string[];
  focusedDiagramId: string | null;
  focusedDiagramPath?: string[];
  activeDiagramSelection: { diagramPath: string[] } | null;
}): string[] | null {
  const focusedPath = resolveFocusedDiagramPath(state);
  if (focusedPath) return focusedPath;
  if (state.activeDiagramSelection) {
    const resolved = resolveDiagramByPath(
      state.nodes,
      state.activeDiagramSelection.diagramPath
    );
    if (resolved && (resolved.doc.mode ?? 'editing') === 'editing') {
      return state.activeDiagramSelection.diagramPath;
    }
  }
  if (state.selectedNodeIds.length === 1) {
    const node = state.nodes[state.selectedNodeIds[0]];
    if (node?.type === 'diagram') {
      const mode = node.data?.diagram?.mode ?? 'editing';
      if (mode === 'editing') {
        return [node.id];
      }
    }
  }
  return null;
}

export function buildDiagramInnerNode(
  nodeInput: Omit<Partial<NeuroNode>, 'data'> & {
    type?: NeuroNodeType;
    data?: Partial<NeuroNodeData>;
  },
  isDark = false
): NeuroNode {
  const id =
    nodeInput.id ||
    `diag-node-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  // Same normalization as Page `addNode`: an object created inside a Diagram is identical
  // (label, colors, border, size, z-order, container documents) to the same object on the Page.
  const resolved = resolveNewNodeDefaults(nodeInput, isDark);
  const data = resolved.data;
  const type = resolved.type;
  if (type === 'diagram' && data.diagramKind === undefined) {
    data.diagramKind = 'flowchart';
  }

  return {
    id,
    type,
    position: nodeInput.position ? { ...nodeInput.position } : { x: 40, y: 40 },
    width: resolved.width,
    height: resolved.height,
    locked: resolved.locked,
    ...(nodeInput.groupId ? { groupId: nodeInput.groupId } : {}),
    ...(nodeInput.parentId ? { parentId: nodeInput.parentId } : {}),
    zIndex: resolved.zIndex,
    data,
  };
}

/**
 * Applies ELK hierarchical auto-layout to a DiagramDocument while skipping locked nodes
 * and preserving the document's connector routing and line jump settings.
 */
export function applyDiagramElkLayout(doc: DiagramDocument): DiagramDocument {
  if (doc.nodes.length === 0) return doc;
  const spacingCfg = SPACING_PRESETS[doc.layoutSpacing] || SPACING_PRESETS.normal;
  const isLocked = (n: NeuroNode) => Boolean(n.locked || n.data?.locked);
  const lockedIds = new Set(doc.nodes.filter(isLocked).map((n) => n.id));
  // Floating = unlocked root-level, non-Frame object with no Connector attached.
  const connectedIds = new Set<string>();
  for (const e of doc.edges) {
    connectedIds.add(e.source);
    connectedIds.add(e.target);
  }
  const floatingMode = doc.floatingLayout === 'gather' ? 'gather' : 'leave';
  const floating = doc.nodes.filter(
    (n) => !lockedIds.has(n.id) && !n.parentId && n.type !== 'frame' && !connectedIds.has(n.id)
  );
  const floatingIds = new Set(floating.map((n) => n.id));
  const movable = doc.nodes.filter((n) => !lockedIds.has(n.id) && !floatingIds.has(n.id));
  const movableEdges = doc.edges.filter(
    (e) => !lockedIds.has(e.source) && !lockedIds.has(e.target)
  );
  const direction = doc.diagramOrientation || 'TB';
  const layoutResult =
    movable.length > 0
      ? calculateElkLayoutSync(movable, movableEdges, {
          direction,
          nodeSpacing: spacingCfg.nodeSpacing,
          layerSpacing: spacingCfg.layerSpacing,
        })
      : { nodes: [] as NeuroNode[], edges: [] as NeuroEdge[] };

  // Locked root-level nodes are fixed obstacles: shift the laid-out block (preserving its
  // relative structure) along the flow axis until it no longer overlaps any of them.
  // In 'leave' mode Floating objects are fixed obstacles too.
  const obstacles = doc.nodes.filter(
    (n) =>
      !n.parentId &&
      (lockedIds.has(n.id) || (floatingMode === 'leave' && floatingIds.has(n.id)))
  );
  let laidOut = layoutResult.nodes;
  if (obstacles.length > 0) {
    const gap = spacingCfg.nodeSpacing;
    const horizontal = direction === 'LR' || direction === 'RL';
    const rect = (n: NeuroNode) => ({
      x: n.position.x,
      y: n.position.y,
      w: n.width ?? 160,
      h: n.height ?? 60,
    });
    let shift = 0;
    for (let i = 0; i < 100; i += 1) {
      let needed = 0;
      for (const n of laidOut) {
        if (n.parentId) continue;
        const r = rect(n);
        const ax = horizontal ? r.x + shift : r.x;
        const ay = horizontal ? r.y : r.y + shift;
        for (const o of obstacles) {
          const q = rect(o);
          const overlaps =
            ax < q.x + q.w + gap && ax + r.w + gap > q.x &&
            ay < q.y + q.h + gap && ay + r.h + gap > q.y;
          if (overlaps) {
            const clear = horizontal ? q.x + q.w + gap - r.x : q.y + q.h + gap - r.y;
            needed = Math.max(needed, clear);
          }
        }
      }
      if (needed === 0) break;
      shift = needed;
    }
    if (shift !== 0) {
      laidOut = laidOut.map((n) =>
        n.parentId
          ? n
          : {
              ...n,
              position: horizontal
                ? { x: n.position.x + shift, y: n.position.y }
                : { x: n.position.x, y: n.position.y + shift },
            }
      );
    }
  }

  const laidOutById = new Map(laidOut.map((n) => [n.id, n]));
  let nextNodes = doc.nodes.map((orig) => laidOutById.get(orig.id) ?? orig);
  if (floatingMode === 'gather' && floating.length > 0) {
    nextNodes = gatherFloatingNodes(
      nextNodes,
      floatingIds,
      direction,
      spacingCfg.nodeSpacing
    );
  }
  const laidOutEdgesById = new Map(layoutResult.edges.map((e) => [e.id, e]));
  const mergedEdges = doc.edges.map((e) => laidOutEdgesById.get(e.id) ?? e);

  const nextEdges = applyEdgeRouting(
    mergedEdges,
    doc.connectorRouting || 'smoothstep',
    false,
    doc.lineJumpsEnabled
  );

  return {
    ...doc,
    nodes: nextNodes,
    edges: nextEdges,
  };
}

/**
 * Places Floating objects as a tidy grid block in free space: beside everything else
 * (laid-out, locked, Frames) along the cross axis of the flow, so it can never overlap them.
 */
function gatherFloatingNodes(
  nodes: NeuroNode[],
  floatingIds: Set<string>,
  direction: string,
  gap: number
): NeuroNode[] {
  const abs = withAbsolutePositions(nodes);
  const others = abs.filter((n) => !floatingIds.has(n.id));
  const floats = abs
    .filter((n) => floatingIds.has(n.id))
    .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
  const horizontal = direction === 'LR' || direction === 'RL';
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of others) {
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + (n.width ?? 160));
    maxY = Math.max(maxY, n.position.y + (n.height ?? 60));
  }
  const hasOthers = others.length > 0;
  const cols = Math.ceil(Math.sqrt(floats.length));
  const cellW = Math.max(...floats.map((n) => n.width ?? 160)) + gap;
  const cellH = Math.max(...floats.map((n) => n.height ?? 60)) + gap;
  const originX = hasOthers ? (horizontal ? minX : maxX + gap * 2) : 100;
  const originY = hasOthers ? (horizontal ? maxY + gap * 2 : minY) : 100;
  const placed = new Map<string, { x: number; y: number }>();
  floats.forEach((n, i) => {
    placed.set(n.id, {
      x: originX + (i % cols) * cellW,
      y: originY + Math.floor(i / cols) * cellH,
    });
  });
  return nodes.map((n) => (placed.has(n.id) ? { ...n, position: placed.get(n.id)! } : n));
}

// ---------------------------------------------------------------------------------------------
// Frame containment (Page parity): children of a Frame store a Frame-relative `position`
// ---------------------------------------------------------------------------------------------

/**
 * Same nodes, but every Frame child carries its ABSOLUTE position. Used for rendering, hit
 * testing, snapping and marquee selection; the stored document keeps Frame-relative positions.
 */
export function withAbsolutePositions(nodes: NeuroNode[]): NeuroNode[] {
  if (!nodes.some((n) => n.parentId)) return nodes;
  const abs = flattenNestedCoordinates(nodes);
  return nodes.map((n) => {
    if (!n.parentId) return n;
    const p = abs.get(n.id);
    return p ? { ...n, position: p } : n;
  });
}

/**
 * Drops ids whose ancestor is also in the set: when a Frame and its child are both selected only
 * the Frame moves explicitly, the child follows through its relative position.
 */
export function excludeMovedDescendants(nodes: NeuroNode[], ids: string[]): string[] {
  const idSet = new Set(ids);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return ids.filter((id) => {
    let cur = byId.get(id)?.parentId;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      if (idSet.has(cur)) return false;
      seen.add(cur);
      cur = byId.get(cur)?.parentId;
    }
    return true;
  });
}

/**
 * Removes `removedIds` and keeps their former children: each child gets its absolute position and
 * loses its `parentId` (Page `deleteNodes` semantics, "Delete Frame keeps content").
 */
export function detachChildrenOfRemovedNodes(
  nodes: NeuroNode[],
  removedIds: Set<string>
): NeuroNode[] {
  if (!nodes.some((n) => n.parentId && removedIds.has(n.parentId))) return nodes;
  const abs = flattenNestedCoordinates(nodes);
  return nodes.map((n) => {
    if (!n.parentId || !removedIds.has(n.parentId) || removedIds.has(n.id)) return n;
    const { parentId: _parentId, extent: _extent, ...rest } = n;
    void _parentId;
    void _extent;
    return { ...rest, position: abs.get(n.id) ?? n.position } as NeuroNode;
  });
}
