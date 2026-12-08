/**
 * Creative-Neuro Algorithmic Engine - Node ID Reconciliation Engine
 * Layer 2 Zero-DOM Pure TypeScript Reconciliation Engine
 *
 * Conforms to specifications in algorithms.md §2.5.
 * Critical capability:
 * Solves the flaw of naive diagrams by preserving user-adjusted coordinates (x, y)
 * and Lock state (`locked: boolean`) during bi-directional Mermaid text sync.
 */

import type {
  NeuroEdge,
  NeuroNode,
  Point,
} from '../../types/index.ts';
import type { ParsedMermaidAST } from './parser.ts';
import { getMermaidId } from './mermaidId.ts';
import { isMermaidFlowchartInScopeNodeType } from './serializer.ts';

export interface ReconcileOptions {
  defaultLocked?: boolean;
  existingEdges?: NeuroEdge[];
  preserveOutOfScope?: boolean;
}

export interface ReconcileResult {
  nodes: NeuroNode[];
  edges: NeuroEdge[];
  addedNodeIds: string[];
  removedNodeIds: string[];
  updatedNodeIds: string[];
}

/**
 * Estimates node dimensions from label text.
 * Preserves 160x60 for standard single-line labels while expanding
 * cleanly for multi-line (<br>) or long architectural descriptions.
 */
function estimateNodeDimensions(label: string): { width: number; height: number } {
  const lines = (label || '').split('\n');
  let maxLineVisualUnits = 0;
  for (const line of lines) {
    let units = 0;
    for (let i = 0; i < line.length; i++) {
      const code = line.charCodeAt(i);
      units += code > 0x024f ? 1.85 : 1;
    }
    if (units > maxLineVisualUnits) maxLineVisualUnits = units;
  }

  if (lines.length <= 1 && maxLineVisualUnits <= 22) {
    return { width: 160, height: 60 };
  }

  const width = Math.min(440, Math.max(160, Math.round(maxLineVisualUnits * 7.8 + 36)));
  const height = Math.max(60, lines.length * 22 + 24);
  return { width, height };
}

/**
 * Reconciles parsed Mermaid AST with existing scene graph nodes and edges.
 */
export function reconcileMermaidAST(
  ast: ParsedMermaidAST,
  existingNodes: NeuroNode[],
  defaultLocked = false,
  options: ReconcileOptions = {}
): ReconcileResult {
  const effectiveDefaultLocked = options.defaultLocked ?? defaultLocked;
  const preserveOutOfScope = options.preserveOutOfScope ?? true;

  const existingNodeMap = new Map<string, NeuroNode>(
    existingNodes
      .filter((n) => isMermaidFlowchartInScopeNodeType(n.type))
      .map((n) => [getMermaidId(n), n])
  );
  // Mermaid ID (as written in the text) -> canvas object id, for edges and parents
  const canvasIdOf = new Map<string, string>();

  const nextNodes: NeuroNode[] = [];
  const addedNodeIds: string[] = [];
  const updatedNodeIds: string[] = [];
  const processedNodeIds = new Set<string>();
  const preservedOutOfScopeIds = new Set<string>();

  // Incremental coordinate allocator for new unplaced nodes
  let autoX = 100;
  let autoY = 100;

  for (const sub of ast.subgraphs || []) {
    canvasIdOf.set(sub.id, existingNodeMap.get(sub.id)?.id ?? sub.id);
  }
  for (const astNode of ast.nodes) {
    canvasIdOf.set(astNode.id, existingNodeMap.get(astNode.id)?.id ?? astNode.id);
  }

  // 1. Process Subgraphs from AST -> create/update frame container nodes
  const astSubgraphs = ast.subgraphs || [];
  const astSubgraphIds = new Set<string>(astSubgraphs.map((s) => s.id));

  for (const sub of astSubgraphs) {
    const subCanvasId = canvasIdOf.get(sub.id)!;
    processedNodeIds.add(subCanvasId);
    const existing = existingNodeMap.get(sub.id);

    // Canonical parentId: only valid if parent container exists in AST
    const canonicalParentId =
      sub.parentSubgraphId && astSubgraphIds.has(sub.parentSubgraphId)
        ? canvasIdOf.get(sub.parentSubgraphId)
        : undefined;

    if (existing) {
      // Preserve coordinates and lock state, update semantic properties
      const preservedLocked = Boolean(existing.locked ?? existing.data?.locked);
      const updatedFrame: NeuroNode = {
        ...existing,
        type: 'frame',
        parentId: canonicalParentId,
        data: {
          ...existing.data,
          title: sub.title,
          label: sub.title,
          direction: sub.direction,
          locked: preservedLocked,
        },
        position: { ...existing.position },
        locked: preservedLocked,
      };
      nextNodes.push(updatedFrame);
      updatedNodeIds.push(subCanvasId);
    } else {
      // New Subgraph Frame Node
      const newFrame: NeuroNode = {
        id: subCanvasId,
        type: 'frame',
        position: { x: autoX, y: autoY },
        width: 320,
        height: 240,
        parentId: canonicalParentId,
        locked: effectiveDefaultLocked,
        data: {
          title: sub.title,
          label: sub.title,
          direction: sub.direction,
          locked: effectiveDefaultLocked,
        },
      };
      nextNodes.push(newFrame);
      addedNodeIds.push(subCanvasId);

      autoX += 360;
      if (autoX > 1200) {
        autoX = 100;
        autoY += 280;
      }
    }
  }

  // 2. Process Leaf Nodes from AST
  for (const astNode of ast.nodes) {
    const nodeCanvasId = canvasIdOf.get(astNode.id)!;
    processedNodeIds.add(nodeCanvasId);
    const existing = existingNodeMap.get(astNode.id);

    // Canonical parentId: if astNode specifies a parent that exists in AST, use it;
    // otherwise it is at the root level (undefined).
    const canonicalParentId =
      astNode.parentId && astSubgraphIds.has(astNode.parentId)
        ? canvasIdOf.get(astNode.parentId)
        : undefined;

    const estimatedDims = estimateNodeDimensions(astNode.label);
    const styleOverrides: Partial<NeuroNode['data']> = {};
    if (astNode.style?.fill) styleOverrides.backgroundColor = astNode.style.fill;
    if (astNode.style?.stroke) styleOverrides.borderColor = astNode.style.stroke;
    if (astNode.style?.color) styleOverrides.color = astNode.style.color;
    if (astNode.style?.strokeWidth !== undefined) styleOverrides.borderWidth = astNode.style.strokeWidth;

    if (existing) {
      // PRESERVE user coordinates (x, y) and Lock state!
      const preservedLocked = Boolean(existing.locked ?? existing.data?.locked);
      const updatedNode: NeuroNode = {
        ...existing,
        parentId: canonicalParentId,
        width: Math.max(existing.width ?? 160, estimatedDims.width),
        height: Math.max(existing.height ?? 60, estimatedDims.height),
        position: { ...existing.position }, // Coordinate strictly preserved
        locked: preservedLocked,
        data: {
          ...existing.data,
          label: astNode.label,
          ...(existing.type === 'text' ? {} : { shapeType: astNode.shapeType }),
          locked: preservedLocked,
          ...styleOverrides,
        },
      };
      nextNodes.push(updatedNode);
      updatedNodeIds.push(nodeCanvasId);
    } else {
      // NEW Node created in Mermaid code
      const pos: Point = { x: autoX, y: autoY };
      autoX += 180;
      if (autoX > 1000) {
        autoX = 100;
        autoY += 120;
      }

      const newNode: NeuroNode = {
        id: nodeCanvasId,
        type: 'shape',
        position: pos,
        width: estimatedDims.width,
        height: estimatedDims.height,
        parentId: canonicalParentId,
        locked: effectiveDefaultLocked,
        data: {
          label: astNode.label,
          shapeType: astNode.shapeType,
          locked: effectiveDefaultLocked,
          isUnplaced: true,
          ...styleOverrides,
        },
      };
      nextNodes.push(newNode);
      addedNodeIds.push(nodeCanvasId);
    }
  }

  // 3. Preserve Out-of-Scope Nodes (image, freehand, line, nested diagram/mindmap) & Identify Removed Nodes
  if (preserveOutOfScope) {
    for (const existing of existingNodes) {
      if (!processedNodeIds.has(existing.id) && !isMermaidFlowchartInScopeNodeType(existing.type)) {
        processedNodeIds.add(existing.id);
        preservedOutOfScopeIds.add(existing.id);
        nextNodes.push(existing);
      }
    }
  }

  const removedNodeIds = existingNodes
    .filter((n) => !processedNodeIds.has(n.id))
    .map((n) => n.id);

  // 4. Reconcile Edges
  const nextEdges: NeuroEdge[] = [];
  ast.edges.forEach((astEdge, idx) => {
    // Only link if both endpoints exist in nextNodes
    const source = canvasIdOf.get(astEdge.source) ?? astEdge.source;
    const target = canvasIdOf.get(astEdge.target) ?? astEdge.target;
    if (!processedNodeIds.has(source) || !processedNodeIds.has(target)) {
      return;
    }

    const edge: NeuroEdge = {
      id: `e_${astEdge.source}_${astEdge.target}_${idx}`,
      source,
      target,
      label: astEdge.label,
      type: 'smoothstep',
      data: {
        label: astEdge.label,
        lineStyle: astEdge.stroke === 'dotted' ? 'dotted' : 'solid',
        arrowEnd: astEdge.arrowHead !== 'none',
        ...(astEdge.arrowStart ? { arrowStart: true } : {}),
        ...(astEdge.stroke === 'thick' ? { strokeWidth: 2.5 } : {}),
      },
    };
    nextEdges.push(edge);
  });

  if (preserveOutOfScope && options.existingEdges) {
    const existingEdgeIds = new Set(nextEdges.map((e) => e.id));
    for (const existingEdge of options.existingEdges) {
      if (existingEdgeIds.has(existingEdge.id)) continue;
      if (
        (preservedOutOfScopeIds.has(existingEdge.source) ||
          preservedOutOfScopeIds.has(existingEdge.target)) &&
        processedNodeIds.has(existingEdge.source) &&
        processedNodeIds.has(existingEdge.target)
      ) {
        nextEdges.push(existingEdge);
        existingEdgeIds.add(existingEdge.id);
      }
    }
  }

  return {
    nodes: nextNodes,
    edges: nextEdges,
    addedNodeIds,
    removedNodeIds,
    updatedNodeIds,
  };
}
