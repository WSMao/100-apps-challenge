/**
 * Creative-Neuro Editor Subsystem - FocusDiagramModal sub-canvas helpers
 * Path: src/components/editor/focusDiagramSubCanvas.ts
 *
 * Pure (React-free) helpers of the legacy Focus sub-canvas: spacing presets, connect / add / resize /
 * navigate / nudge of sub nodes. Extracted from FocusDiagramModal.tsx without behaviour change; the
 * modal re-exports them for existing importers.
 */

import type { Connection } from '@xyflow/react';
import {
  DiagramPipeline,
  applyEdgeRouting,
  calculateMindMapLayout,
  serializeMindMapMermaid,
  resolveMindMapRootId,
} from '../../engine/index.ts';
import type {
  NeuroNode,
  NeuroEdge,
  FlowDirection,
  MindMapDirection,
  EdgeRoutingType,
  ElkSpacingPreset,
} from '../../types/index.ts';
import type { ResizeBounds } from '../canvas/nodes/ResizeHandles.tsx';
import { messages } from '../../i18n/index.ts';

export const SPACING_PRESETS: Record<
  ElkSpacingPreset,
  { nodeSpacing: number; layerSpacing: number; label: string }
> = {
  compact: { nodeSpacing: 36, layerSpacing: 60, label: 'Compact (36 / 60)' },
  normal: { nodeSpacing: 50, layerSpacing: 80, label: 'Normal (50 / 80)' },
  spacious: { nodeSpacing: 80, layerSpacing: 130, label: 'Spacious (80 / 130)' },
};

export interface ConnectDiagramEdgeParams {
  nodes: NeuroNode[];
  edges: NeuroEdge[];
  connection: Connection;
  isMindMapMode: boolean;
  continuousLayout: boolean;
  direction: FlowDirection;
  mindMapDirection: MindMapDirection;
  spacingPreset: ElkSpacingPreset;
  edgeRouting: EdgeRoutingType;
  lineJump: boolean;
}

export function connectDiagramEdge({
  nodes,
  edges,
  connection,
  isMindMapMode,
  continuousLayout,
  direction,
  mindMapDirection,
  spacingPreset,
  edgeRouting,
  lineJump,
}: ConnectDiagramEdgeParams): { nodes: NeuroNode[]; edges: NeuroEdge[]; code: string } {
  const newEdge: NeuroEdge = {
    id: `e-${connection.source}-${connection.target}-${Date.now()}`,
    source: connection.source,
    target: connection.target,
    sourceHandle: connection.sourceHandle || undefined,
    targetHandle: connection.targetHandle || undefined,
    type: edgeRouting,
    data: {
      routingType: edgeRouting,
      jumpArc: lineJump,
    },
  };
  const nextEdges = [...edges, newEdge];

  if (isMindMapMode) {
    const rootId = resolveMindMapRootId(nodes, nextEdges);
    if (continuousLayout) {
      const spacingCfg = SPACING_PRESETS[spacingPreset] || SPACING_PRESETS.normal;
      const res = calculateMindMapLayout(nodes, nextEdges, {
        rootId: rootId || undefined,
        direction: mindMapDirection,
        nodeSpacing: spacingCfg.nodeSpacing,
        layerSpacing: spacingCfg.layerSpacing,
      });
      const routed = applyEdgeRouting(res.edges, edgeRouting || 'bezier', false, lineJump);
      return {
        nodes: res.nodes,
        edges: routed,
        code: serializeMindMapMermaid(res.nodes, routed, res.rootId || undefined),
      };
    }
    return {
      nodes,
      edges: nextEdges,
      code: serializeMindMapMermaid(nodes, nextEdges, rootId || undefined),
    };
  }

  return {
    nodes,
    edges: nextEdges,
    code: DiagramPipeline.serialize(nodes, nextEdges, direction),
  };
}

export function resizeSubNodeBounds(
  nodes: NeuroNode[],
  id: string,
  bounds: ResizeBounds
): NeuroNode[] {
  return nodes.map((n) =>
    n.id === id
      ? {
          ...n,
          width: bounds.width,
          height: bounds.height,
          position: { x: bounds.x, y: bounds.y },
          measured: { width: bounds.width, height: bounds.height },
        }
      : n
  );
}

export interface AddMindMapSubNodeParams {
  nodes: NeuroNode[];
  edges: NeuroEdge[];
  kind: 'child' | 'sibling';
  continuousLayout: boolean;
  mindMapDirection: MindMapDirection;
  spacingPreset: ElkSpacingPreset;
  edgeRouting: EdgeRoutingType;
  lineJump?: boolean;
}

export function addMindMapSubNode({
  nodes,
  edges,
  kind,
  continuousLayout,
  mindMapDirection,
  spacingPreset,
  edgeRouting,
  lineJump = false,
}: AddMindMapSubNodeParams): { nodes: NeuroNode[]; edges: NeuroEdge[]; code: string } {
  const rootId = resolveMindMapRootId(nodes, edges);
  const selectedSubNodes = nodes.filter((n) => n.selected);
  const anchor = selectedSubNodes[0] || nodes.find((n) => n.id === rootId) || nodes[0];
  if (!anchor) {
    return {
      nodes,
      edges,
      code: serializeMindMapMermaid(nodes, edges, rootId || undefined),
    };
  }

  let parentId = anchor.id;
  if (kind === 'sibling' && anchor.id !== rootId) {
    const parentEdge = edges.find((e) => e.target === anchor.id);
    if (parentEdge) parentId = parentEdge.source;
  }

  const newId = `mm_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const newNode: NeuroNode = {
    id: newId,
    type: 'shape',
    position: { x: anchor.position.x + 180, y: anchor.position.y + 40 },
    width: 140,
    height: 48,
    locked: false,
    selected: true,
    data: {
      label: kind === 'child' ? messages().focus.newTopic : messages().focus.siblingTopic,
      shapeType: 'rounded',
      locked: false,
    },
  };
  const newEdge: NeuroEdge = {
    id: `e-${parentId}-${newId}`,
    source: parentId,
    target: newId,
    type: 'bezier',
    data: { routingType: 'bezier' },
  };

  const baseNodes: NeuroNode[] = [...nodes.map((n) => ({ ...n, selected: false })), newNode];
  const baseEdges = [...edges, newEdge];

  if (continuousLayout) {
    const spacingCfg = SPACING_PRESETS[spacingPreset] || SPACING_PRESETS.normal;
    const res = calculateMindMapLayout(baseNodes, baseEdges, {
      rootId: rootId || undefined,
      direction: mindMapDirection,
      nodeSpacing: spacingCfg.nodeSpacing,
      layerSpacing: spacingCfg.layerSpacing,
    });
    const routed = applyEdgeRouting(res.edges, edgeRouting || 'bezier', false, lineJump);
    return {
      nodes: res.nodes,
      edges: routed,
      code: serializeMindMapMermaid(res.nodes, routed, res.rootId || undefined),
    };
  }

  return {
    nodes: baseNodes,
    edges: baseEdges,
    code: serializeMindMapMermaid(baseNodes, baseEdges, rootId || undefined),
  };
}

export function navigateSubNodesDirectionally(
  nodes: NeuroNode[],
  arrowKey: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'
): { nodes: NeuroNode[]; selectedId: string | null } {
  if (nodes.length === 0) return { nodes, selectedId: null };
  const currentNode = nodes.find((n) => n.selected) || nodes[0];
  if (!currentNode) return { nodes, selectedId: null };

  const cX = currentNode.position.x + (currentNode.width || 140) / 2;
  const cY = currentNode.position.y + (currentNode.height || 48) / 2;

  let bestNodeId: string | null = null;
  let bestDist = Infinity;

  for (const node of nodes) {
    if (node.id === currentNode.id) continue;
    const nX = node.position.x + (node.width || 140) / 2;
    const nY = node.position.y + (node.height || 48) / 2;
    const dx = nX - cX;
    const dy = nY - cY;

    let isEligible = false;
    let score = Infinity;

    if (arrowKey === 'ArrowUp' && dy < -5) {
      if (Math.abs(dx) <= Math.abs(dy) * 1.2) {
        isEligible = true;
        score = Math.abs(dy) * 1.0 + Math.abs(dx) * 1.8;
      }
    } else if (arrowKey === 'ArrowDown' && dy > 5) {
      if (Math.abs(dx) <= Math.abs(dy) * 1.2) {
        isEligible = true;
        score = Math.abs(dy) * 1.0 + Math.abs(dx) * 1.8;
      }
    } else if (arrowKey === 'ArrowLeft' && dx < -5) {
      if (Math.abs(dy) <= Math.abs(dx) * 1.2) {
        isEligible = true;
        score = Math.abs(dx) * 1.0 + Math.abs(dy) * 1.8;
      }
    } else if (arrowKey === 'ArrowRight' && dx > 5) {
      if (Math.abs(dy) <= Math.abs(dx) * 1.2) {
        isEligible = true;
        score = Math.abs(dx) * 1.0 + Math.abs(dy) * 1.8;
      }
    }

    if (isEligible && score < bestDist) {
      bestDist = score;
      bestNodeId = node.id;
    }
  }

  if (!bestNodeId) {
    return { nodes, selectedId: null };
  }

  return {
    nodes: nodes.map((n) => ({ ...n, selected: n.id === bestNodeId })),
    selectedId: bestNodeId,
  };
}

export function nudgeSubNodes(
  nodes: NeuroNode[],
  key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight',
  shiftKey = false
): { nodes: NeuroNode[]; moved: boolean } {
  const step = shiftKey ? 10 : 1;
  const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
  const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;

  let moved = false;
  const nextNodes = nodes.map((n) => {
    if (!n.selected || n.locked || n.data?.locked) return n;
    moved = true;
    return {
      ...n,
      position: {
        x: n.position.x + dx,
        y: n.position.y + dy,
      },
    };
  });

  return { nodes: nextNodes, moved };
}
