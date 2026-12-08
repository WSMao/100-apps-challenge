/**
 * Creative-Neuro - Mermaid ID alias (short, stable Mermaid IDs)
 *
 * A new Diagram object gets a short Mermaid ID = type abbreviation + running number
 * (e.g. rec_1). It is stored in `data.mermaidId`; the canvas object id never changes.
 * Counters live per Diagram per prefix, only increase, and are never reused.
 * Objects without the field (existing Diagrams, imported Mermaid) fall back to their canvas id.
 */

import type { NeuroNode, NeuroNodeType, ShapeType } from '../../types/index.ts';

const SHAPE_PREFIX: Record<ShapeType, string> = {
  rectangle: 'rec',
  rounded: 'rnd',
  circle: 'cir',
  diamond: 'dia',
  cylinder: 'cyl',
  database: 'dbs',
  pill: 'pil',
  stadium: 'std',
  subroutine: 'sub',
  note: 'nte',
  hexagon: 'hex',
};

export function mermaidIdPrefixFor(type?: NeuroNodeType | string, shapeType?: ShapeType): string {
  if (type === 'text') return 'txt';
  if (type === 'frame') return 'sg'; // Subgraph (was 'frm'; existing frm_N IDs are kept as stored)
  if (!type || type === 'shape') return SHAPE_PREFIX[shapeType ?? 'rectangle'] ?? 'rec';
  return 'obj';
}

/** The ID this object has in Mermaid text. */
export function getMermaidId(node: Pick<NeuroNode, 'id' | 'data'>): string {
  return node.data?.mermaidId || node.id;
}

export function allocateMermaidId(
  counters: Record<string, number> | undefined,
  existingNodes: Pick<NeuroNode, 'id' | 'data'>[],
  prefix: string
): { mermaidId: string; counters: Record<string, number> } {
  const taken = new Set(existingNodes.map(getMermaidId));
  let n = (counters?.[prefix] ?? 0) + 1;
  while (taken.has(`${prefix}_${n}`)) n++;
  return { mermaidId: `${prefix}_${n}`, counters: { ...counters, [prefix]: n } };
}
