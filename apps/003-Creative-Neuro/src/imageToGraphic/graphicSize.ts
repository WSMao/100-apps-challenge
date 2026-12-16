/**
 * How big the object made from a converted Image is, and where its content sits (spec #253, #305). Pure.
 * Path: src/imageToGraphic/graphicSize.ts
 */
import type { DiagramDocument, MindMapDocument } from '../types/index.ts';
import { computeDiagramViewportForFit } from '../engine/diagram/diagramDocumentEngine.ts';
import { computeMindMapViewportForFit, DEFAULT_MINDMAP_NODE_HEIGHT, DEFAULT_MINDMAP_NODE_WIDTH } from '../engine/mindmap/mindmapDocumentEngine.ts';

/** Height of the Diagram's title bar (the same as `DIAGRAM_HEADER_HEIGHT` of the focus workspace). */
const HEADER = 34;
const PADDING = 24;
const MIN = { width: 320, height: 200 };
const MAX = { width: 1600, height: 1200 };

const clamp = (value: number, [min, max]: [number, number]) => Math.min(max, Math.max(min, value));

/** The Diagram object's size for `doc`: its content plus padding and the title bar, kept within sane limits. */
export function diagramObjectSize(doc: DiagramDocument): { width: number; height: number } {
  if (doc.nodes.length === 0) return { width: 520, height: 340 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of doc.nodes) {
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + (n.width ?? 160));
    maxY = Math.max(maxY, n.position.y + (n.height ?? 60));
  }
  return {
    width: Math.round(clamp(maxX - minX + PADDING * 2, [MIN.width, MAX.width])),
    height: Math.round(clamp(maxY - minY + PADDING * 2 + HEADER, [MIN.height, MAX.height])),
  };
}

/** `doc` with its viewport fitting all content in an object of `size`. */
export function withFittedViewport(doc: DiagramDocument, size: { width: number; height: number }): DiagramDocument {
  return { ...doc, viewport: computeDiagramViewportForFit(doc.nodes, size.width, size.height - HEADER, PADDING) };
}

/** The MindMap object's size for `doc` (#307): its topics plus padding and the title bar, kept within sane limits. */
export function mindMapObjectSize(doc: MindMapDocument): { width: number; height: number } {
  const nodes = doc.nodes.filter((n) => !n.hidden);
  if (nodes.length === 0) return { width: 520, height: 340 };
  const minX = Math.min(...nodes.map((n) => n.position.x));
  const minY = Math.min(...nodes.map((n) => n.position.y));
  const maxX = Math.max(...nodes.map((n) => n.position.x + (n.width ?? DEFAULT_MINDMAP_NODE_WIDTH)));
  const maxY = Math.max(...nodes.map((n) => n.position.y + (n.height ?? DEFAULT_MINDMAP_NODE_HEIGHT)));
  return {
    width: Math.round(clamp(maxX - minX + PADDING * 2, [MIN.width, MAX.width])),
    height: Math.round(clamp(maxY - minY + PADDING * 2 + HEADER, [MIN.height, MAX.height])),
  };
}

/** `doc` with its viewport fitting all topics in an object of `size`. */
export function withFittedMindMapViewport(doc: MindMapDocument, size: { width: number; height: number }): MindMapDocument {
  return { ...doc, viewport: computeMindMapViewportForFit(doc.nodes, size.width, size.height - HEADER, PADDING) };
}
