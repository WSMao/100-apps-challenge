/**
 * Creative-Neuro Diagram Document Engine
 * Path: src/engine/diagram/diagramDocumentEngine.ts
 *
 * Pure functions for creating and managing isolated DiagramDocument containers
 * and their independent viewport math.
 */

import type {
  DiagramDocument,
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
import { SPACING_PRESETS, applyEdgeRouting } from './diagramPipeline.ts';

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
      label: 'Untitled Diagram',
      title: 'Untitled Diagram',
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

export function resolveActiveEditingDiagramPath(state: {
  nodes: Record<string, NeuroNode>;
  selectedNodeIds: string[];
  focusedDiagramId: string | null;
  activeDiagramSelection: { diagramPath: string[] } | null;
}): string[] | null {
  if (state.focusedDiagramId && state.nodes[state.focusedDiagramId]?.type === 'diagram') {
    return [state.focusedDiagramId];
  }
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
  const type: NeuroNodeType = nodeInput.type || 'shape';
  const defaultDims: Record<string, { w: number; h: number }> = {
    shape: { w: 160, h: 60 },
    line: { w: 160, h: 32 },
    text: { w: 160, h: 40 },
    image: { w: 240, h: 180 },
    freehand: { w: 160, h: 100 },
    frame: { w: 360, h: 240 },
    diagram: { w: 420, h: 280 },
    mindmap: { w: 420, h: 280 },
  };
  const dims = defaultDims[type] || { w: 160, h: 60 };
  const inputData = (nodeInput.data || {}) as Partial<NeuroNodeData>;
  const data: NeuroNodeData = {
    label: inputData.label ?? (type === 'text' ? 'Text Note' : type === 'frame' ? 'Frame' : 'Node'),
    ...inputData,
    locked: Boolean(inputData.locked ?? nodeInput.locked),
  };

  if (type === 'diagram' && !data.diagram) {
    data.diagram = createDefaultDiagramDocument();
    data.diagramMode = data.diagramMode ?? 'embedded';
    data.diagramKind = data.diagramKind ?? 'flowchart';
    data.title = data.title ?? data.label ?? 'Untitled Diagram';
    data.backgroundColor = data.backgroundColor ?? 'transparent';
    data.borderColor = data.borderColor ?? 'transparent';
  } else if (type === 'mindmap' && !data.mindmap) {
    data.mindmap = createDefaultMindMapDocument({ isDark });
    data.title = data.title ?? data.label ?? 'Untitled MindMap';
    data.backgroundColor = data.backgroundColor ?? 'transparent';
    data.borderColor = data.borderColor ?? 'transparent';
  }

  return {
    id,
    type,
    position: nodeInput.position ? { ...nodeInput.position } : { x: 40, y: 40 },
    width: nodeInput.width ?? dims.w,
    height: nodeInput.height ?? dims.h,
    locked: Boolean(nodeInput.locked ?? data.locked),
    ...(nodeInput.groupId ? { groupId: nodeInput.groupId } : {}),
    ...(nodeInput.parentId ? { parentId: nodeInput.parentId } : {}),
    ...(nodeInput.zIndex !== undefined ? { zIndex: nodeInput.zIndex } : {}),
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
  const movable = doc.nodes.filter((n) => !lockedIds.has(n.id));
  const movableEdges = doc.edges.filter(
    (e) => !lockedIds.has(e.source) && !lockedIds.has(e.target)
  );
  const direction = doc.diagramOrientation || 'TB';
  const layoutResult = calculateElkLayoutSync(movable, movableEdges, {
    direction,
    nodeSpacing: spacingCfg.nodeSpacing,
    layerSpacing: spacingCfg.layerSpacing,
  });

  // Locked root-level nodes are fixed obstacles: shift the laid-out block (preserving its
  // relative structure) along the flow axis until it no longer overlaps any of them.
  const obstacles = doc.nodes.filter((n) => lockedIds.has(n.id) && !n.parentId);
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
  const nextNodes = doc.nodes.map((orig) => laidOutById.get(orig.id) ?? orig);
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
