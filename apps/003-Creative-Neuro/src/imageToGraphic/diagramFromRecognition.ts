/**
 * Recognition result to Diagram (spec #253, #305). Pure: no store, no network, no clock, no randomness.
 * Path: src/imageToGraphic/diagramFromRecognition.ts
 *
 * #305 converts node text, Shape outlines, Connector ends / direction / label and the flow direction, then lays
 * the nodes out with the Diagram's own Auto Layout and writes the Mermaid text (Mermaid sync on, ADR-0006).
 * #306 adds Frames (`groups`, diagramGroups.ts), style (diagramStyle.ts) and the relative positions
 * (diagramPlacement.ts); without a position for every node the Auto Layout still places everything.
 */
import type { DiagramDocument, NeuroEdge, NeuroNode, ShapeType } from '../types/index.ts';
import type { ImageRecognition, RecognizedEdge, RecognizedNode } from '../ai/recognition/types.ts';
import { allocateMermaidId, mermaidIdPrefixFor } from '../engine/mermaid/mermaidId.ts';
import { serializeMermaid } from '../engine/mermaid/serializer.ts';
import { applyDiagramElkLayout, buildDiagramInnerNode, createDefaultDiagramDocument } from '../engine/diagram/diagramDocumentEngine.ts';
import { edgeStyleData, nodeStyleData } from './diagramStyle.ts';
import { planFrames } from './diagramGroups.ts';
import { PLACEMENT_ORIGIN, frameAround, placeByPicture, type Rect } from './diagramPlacement.ts';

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

const validBox = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1;

/** The size of a node: the picture's box when it gave one (clamped to something readable), else a fit for the text. */
function pictureSizeFor(item: RecognizedNode): { width: number; height: number } {
  const fit = nodeSizeFor(item);
  if (!validBox(item.w) || !validBox(item.h)) return fit;
  return {
    width: Math.round(Math.min(320, Math.max(fit.width * 0.75, item.w * 1200))),
    height: Math.round(Math.min(200, Math.max(40, item.h * 800))),
  };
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
          ...pictureSizeFor(item),
          data: { label: item.text, shapeType, mermaidId: allocated.mermaidId, ...nodeStyleData(item, skipped) },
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
    edges.push(buildEdge(`${idPrefix}-edge-${edges.length + 1}`, source, target, item, skipped));
  }

  // --- frames (groups) ---------------------------------------------------
  const frames = planFrames(recognition, idOf, skipped);
  const frameNodes: NeuroNode[] = [];
  for (const frame of frames) {
    const allocated = allocateMermaidId(counters, [...nodes, ...frameNodes], mermaidIdPrefixFor('frame'));
    counters = allocated.counters;
    frameNodes.push(
      buildDiagramInnerNode(
        {
          id: `${idPrefix}-frame-${frameNodes.length + 1}`,
          type: 'frame',
          position: { x: 0, y: 0 },
          data: { label: frame.title, title: frame.title, mermaidId: allocated.mermaidId, ...frame.style },
        },
        isDark
      )
    );
  }
  const frameIdOf = new Map(frames.map((frame, i) => [frame.key, frameNodes[i].id]));
  const parentOfNode = new Map<string, string>();
  for (const frame of frames) for (const member of frame.nodeIds) parentOfNode.set(idOf.get(member)!, frameIdOf.get(frame.key)!);
  const members = nodes.map((node) => (parentOfNode.has(node.id) ? { ...node, parentId: parentOfNode.get(node.id) } : node));
  const framed = frameNodes.map((node, i) => (frames[i].parentKey ? { ...node, parentId: frameIdOf.get(frames[i].parentKey!) } : node));

  // --- document ----------------------------------------------------------
  const base = createDefaultDiagramDocument({
    nodes: [...framed, ...members],
    edges,
    diagramOrientation: recognition.direction,
    mermaidSyncEnabled: true,
  });
  const withCounters: DiagramDocument = { ...base, mermaidIdCounters: counters };
  // Relative positions (#306): used when every node has one, otherwise the Diagram's own Auto Layout places everything.
  const placed = placeInPicture(recognition, idOf, withCounters, frames, frameIdOf, skipped);
  const laidOut = placed ?? applyDiagramElkLayout(withCounters);
  const document: DiagramDocument = {
    ...laidOut,
    mermaidCode: serializeMermaid(laidOut.nodes, laidOut.edges, laidOut.diagramOrientation),
  };
  return { document, skipped };
}

function placeInPicture(
  recognition: ImageRecognition,
  idOf: Map<string, string>,
  doc: DiagramDocument,
  frames: ReturnType<typeof planFrames>,
  frameIdOf: Map<string, string>,
  skipped: string[]
): DiagramDocument | null {
  const items = recognition.nodes
    .filter((item) => idOf.has(item.id) && idOf.get(item.id) !== undefined)
    .filter((item, i, all) => all.findIndex((other) => other.id === item.id) === i)
    .map((item) => {
      const node = doc.nodes.find((candidate) => candidate.id === idOf.get(item.id))!;
      return { id: node.id, x: item.x, y: item.y, width: node.width ?? 120, height: node.height ?? 56 };
    });
  const rects = placeByPicture(items);
  if (!rects) {
    if (items.some((item) => item.x !== undefined || item.y !== undefined)) skipped.push('some nodes have no usable position, so the whole diagram was placed by Auto Layout');
    return null;
  }
  // Frames from the inside out: a Frame surrounds its members and its child Frames.
  const frameRect = new Map<string, Rect>();
  const parentKeyOf = new Map(frames.map((frame) => [frame.key, frame.parentKey]));
  const byDepth = (key: string) => {
    let depth = 0;
    for (let k = parentKeyOf.get(key); k; k = parentKeyOf.get(k)) depth += 1;
    return depth;
  };
  const memberRects = (key: string): Rect[] => {
    const frame = frames.find((f) => f.key === key)!;
    const own = frame.nodeIds.map((member) => rects.get(idOf.get(member)!)!);
    const children = frames.filter((f) => f.parentKey === key).map((f) => frameRect.get(f.key)!);
    return [...own, ...children];
  };
  for (const frame of [...frames].sort((a, b) => byDepth(b.key) - byDepth(a.key))) frameRect.set(frame.key, frameAround(memberRects(frame.key)));
  // Make the whole picture start at the origin again (Frame padding can push it negative).
  const all = [...rects.values(), ...frameRect.values()];
  const shiftX = PLACEMENT_ORIGIN - Math.min(...all.map((r) => r.x));
  const shiftY = PLACEMENT_ORIGIN - Math.min(...all.map((r) => r.y));
  const absolute = new Map<string, Rect>();
  for (const [id, rect] of rects) absolute.set(id, { ...rect, x: rect.x + shiftX, y: rect.y + shiftY });
  for (const [key, rect] of frameRect) absolute.set(frameIdOf.get(key)!, { ...rect, x: rect.x + shiftX, y: rect.y + shiftY });
  const nodes = doc.nodes.map((node) => {
    const rect = absolute.get(node.id);
    if (!rect) return node;
    const parent = node.parentId ? absolute.get(node.parentId) : undefined;
    const position = { x: rect.x - (parent?.x ?? 0), y: rect.y - (parent?.y ?? 0) };
    return node.type === 'frame' ? { ...node, position, width: rect.width, height: rect.height } : { ...node, position };
  });
  return { ...doc, nodes };
}

function buildEdge(id: string, source: string, target: string, item: RecognizedEdge, skipped: string[]): NeuroEdge {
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
      ...edgeStyleData(item, skipped),
      ...(label ? { label, labelT: 0.5, labelPlacement: 'on-line' as const } : {}),
    },
  };
}
