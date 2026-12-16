/**
 * Lines and boxes for drawing a converted Diagram read-only (#305, spec #253). Pure.
 * Path: src/imageToGraphic/previewGeometry.ts
 *
 * The preview does not run the real Diagram editor (#310 decides how the editable one works); it draws what the
 * converter made: each node's outline and text, each Connector as a line between the node borders with an arrowhead and label.
 */
import type { DiagramDocument, NeuroNode, ShapeType } from '../types/index.ts';

export interface PreviewNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  shape: ShapeType;
  label: string;
  fill: string;
  stroke: string;
  textColor: string;
}

export interface PreviewEdge {
  id: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  label?: string;
  arrowEnd: boolean;
  arrowStart: boolean;
  dashed: boolean;
  color: string;
}

export interface PreviewGeometry {
  viewBox: { x: number; y: number; w: number; h: number };
  nodes: PreviewNode[];
  edges: PreviewEdge[];
}

const MARGIN = 24;

/** Where the line from the center of box `b` toward point `p` leaves the box. */
function borderPoint(b: { x: number; y: number; w: number; h: number }, p: { x: number; y: number }) {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const dx = p.x - cx;
  const dy = p.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const scale = Math.min(dx === 0 ? Infinity : b.w / 2 / Math.abs(dx), dy === 0 ? Infinity : b.h / 2 / Math.abs(dy));
  return { x: cx + dx * scale, y: cy + dy * scale };
}

export function previewGeometry(doc: DiagramDocument): PreviewGeometry {
  const nodes: PreviewNode[] = doc.nodes
    .filter((n: NeuroNode) => n.type === 'shape' || n.type === 'text')
    .map((n) => ({
      id: n.id,
      x: n.position.x,
      y: n.position.y,
      w: n.width ?? 160,
      h: n.height ?? 60,
      shape: n.data.shapeType ?? 'rectangle',
      label: n.data.label ?? '',
      fill: n.data.backgroundColor ?? '#ffffff',
      stroke: n.data.borderColor ?? '#94a3b8',
      textColor: n.data.color ?? '#0f172a',
    }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges: PreviewEdge[] = [];
  for (const e of doc.edges) {
    const a = byId.get(e.source);
    const b = byId.get(e.target);
    if (!a || !b) continue;
    const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
    const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    edges.push({
      id: e.id,
      from: borderPoint(a, cb),
      to: borderPoint(b, ca),
      label: e.data?.label,
      arrowEnd: e.data?.arrowEnd !== false,
      arrowStart: Boolean(e.data?.arrowStart),
      dashed: e.data?.lineStyle === 'dashed' || e.data?.lineStyle === 'dotted',
      color: e.data?.color ?? '#64748b',
    });
  }
  if (nodes.length === 0) return { viewBox: { x: 0, y: 0, w: 200, h: 100 }, nodes, edges };
  const minX = Math.min(...nodes.map((n) => n.x));
  const minY = Math.min(...nodes.map((n) => n.y));
  const maxX = Math.max(...nodes.map((n) => n.x + n.w));
  const maxY = Math.max(...nodes.map((n) => n.y + n.h));
  return { viewBox: { x: minX - MARGIN, y: minY - MARGIN, w: maxX - minX + MARGIN * 2, h: maxY - minY + MARGIN * 2 }, nodes, edges };
}
