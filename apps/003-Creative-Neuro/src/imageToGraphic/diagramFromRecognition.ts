/**
 * Recognition result to Diagram (spec #253, #305). Pure: no store, no network, no clock, no randomness.
 * Path: src/imageToGraphic/diagramFromRecognition.ts
 *
 * #305 converts node text, Shape outlines, Connector ends / direction / label and the flow direction, then lays
 * the nodes out with the Diagram's own Auto Layout and writes the Mermaid text (Mermaid sync on, ADR-0006).
 * #306 adds Frames (`groups`), style and the relative positions in a SEPARATE step after `layout` (see the
 * marked seam below), so it does not need to touch the node / edge building here.
 */
import type { DiagramDocument, NeuroEdge, NeuroNode, ShapeType } from '../types/index.ts';
import type { ImageRecognition, RecognizedEdge, RecognizedNode } from '../ai/recognition/types.ts';
import { allocateMermaidId, mermaidIdPrefixFor } from '../engine/mermaid/mermaidId.ts';
import { serializeMermaid } from '../engine/mermaid/serializer.ts';
import { applyDiagramElkLayout, buildDiagramInnerNode, createDefaultDiagramDocument } from '../engine/diagram/diagramDocumentEngine.ts';

export interface DiagramFromRecognitionOptions {
  isDark?: boolean;
  /** Prefix of the ids made here (`<prefix>-node-1`, `<prefix>-edge-1`). Default `conv`. Same input and prefix give the same result. */
  idPrefix?: string;
}

export interface DiagramConversion {
  document: DiagramDocument;
  /** What could not be converted, in words for the developer (not shown to the user). */
  skipped: string[];
}

const isWide = (char: string) => /[⺀-鿿豈-﫿＀-￯]/.test(char);

/** A node size that fits its text on a line or two (px; the outline adds room). */
export function nodeSizeFor(node: Pick<RecognizedNode, 'text' | 'shape'>): { width: number; height: number } {
  const textWidth = [...node.text].reduce((sum, char) => sum + (isWide(char) ? 15 : 8), 0);
  const width = Math.min(280, Math.max(120, textWidth + 40));
  switch (node.shape) {
    case 'diamond':
      return { width: Math.round(width * 1.3), height: 90 };
    case 'circle':
      return { width: Math.max(width, 100), height: Math.max(width, 100) };
    case 'hexagon':
    case 'cylinder':
      return { width, height: 70 };
    default:
      return { width, height: 56 };
  }
}

const shapeTypeOf = (node: RecognizedNode): ShapeType => (node.shape === 'other' ? 'rectangle' : node.shape);

export function recognitionToDiagram(recognition: ImageRecognition, options: DiagramFromRecognitionOptions = {}): DiagramConversion {
  const { isDark = false, idPrefix = 'conv' } = options;
  const skipped: string[] = [];

  // --- nodes -------------------------------------------------------------
  const idOf = new Map<string, string>();
  const nodes: NeuroNode[] = [];
  let counters: Record<string, number> | undefined;
  for (const item of recognition.nodes) {
    if (idOf.has(item.id)) {
      skipped.push(`duplicate node id "${item.id}"`);
      continue;
    }
    const id = `${idPrefix}-node-${idOf.size + 1}`;
    idOf.set(item.id, id);
    const shapeType = shapeTypeOf(item);
    const allocated = allocateMermaidId(counters, nodes, mermaidIdPrefixFor('shape', shapeType));
    counters = allocated.counters;
    nodes.push(
      buildDiagramInnerNode(
        {
          id,
          type: 'shape',
          position: { x: 0, y: 0 },
          ...nodeSizeFor(item),
          data: { label: item.text, shapeType, mermaidId: allocated.mermaidId },
        },
        isDark
      )
    );
  }

  // --- connectors --------------------------------------------------------
  const edges: NeuroEdge[] = [];
  for (const item of recognition.edges) {
    const source = idOf.get(item.from);
    const target = idOf.get(item.to);
    if (!source || !target) {
      skipped.push(`connector ${item.from} -> ${item.to} points at a node that was not found`);
      continue;
    }
    edges.push(buildEdge(`${idPrefix}-edge-${edges.length + 1}`, source, target, item));
  }

  // --- document ----------------------------------------------------------
  const base = createDefaultDiagramDocument({
    nodes,
    edges,
    diagramOrientation: recognition.direction,
    mermaidSyncEnabled: true,
  });
  const withCounters: DiagramDocument = { ...base, mermaidIdCounters: counters };
  // Seam for #306: Frames, style and relative positions are applied to `withCounters` / `laidOut` here.
  const laidOut = applyDiagramElkLayout(withCounters);
  const document: DiagramDocument = {
    ...laidOut,
    mermaidCode: serializeMermaid(laidOut.nodes, laidOut.edges, laidOut.diagramOrientation),
  };
  return { document, skipped };
}

function buildEdge(id: string, source: string, target: string, item: RecognizedEdge): NeuroEdge {
  const label = item.label?.trim();
  return {
    id,
    source,
    target,
    type: 'smoothstep',
    data: {
      routingType: 'smoothstep',
      arrowStart: false,
      arrowEnd: item.directed,
      ...(label ? { label, labelT: 0.5, labelPlacement: 'on-line' as const } : {}),
    },
  };
}
