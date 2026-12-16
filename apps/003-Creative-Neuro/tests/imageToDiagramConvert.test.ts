/**
 * #305 — Recognition result to Diagram (spec #253): a pure converter. Public seam: `recognitionToDiagram`.
 */
import { describe, it, expect } from 'vitest';
import { recognitionToDiagram } from '../src/imageToGraphic/index.ts';
import { parseMermaid, validateFlowchartMermaidSyntax } from '../src/engine/index.ts';
import { SHAPE_TYPES } from '../src/canvasTools/tools/createShape.ts';
import type { ImageRecognition } from '../src/ai/recognition/index.ts';

const recognition = (over: Partial<ImageRecognition> = {}): ImageRecognition => ({
  kind: 'diagram',
  direction: 'TB',
  nodes: [],
  edges: [],
  groups: [],
  ...over,
});

const FLOW = recognition({
  direction: 'LR',
  nodes: [
    { id: 'n1', text: '開始', shape: 'pill' },
    { id: 'n2', text: 'Is it valid?', shape: 'diamond' },
    { id: 'n3', text: '儲存 Save', shape: 'rectangle' },
    { id: 'n4', text: 'Reject', shape: 'other' },
  ],
  edges: [
    { from: 'n1', to: 'n2', directed: true },
    { from: 'n2', to: 'n3', label: '是', directed: true },
    { from: 'n2', to: 'n4', label: 'No', directed: false },
  ],
});

describe('#305 recognitionToDiagram', () => {
  it('turns nodes into Shapes with their text (Chinese and English) and mapped outline', () => {
    const { document } = recognitionToDiagram(FLOW, { idPrefix: 't' });
    expect(document.nodes.map((n) => [n.data.label, n.type, n.data.shapeType])).toEqual([
      ['開始', 'shape', 'pill'],
      ['Is it valid?', 'shape', 'diamond'],
      ['儲存 Save', 'shape', 'rectangle'],
      ['Reject', 'shape', 'rectangle'],
    ]);
    expect(document.nodes.map((n) => n.id)).toEqual(['t-node-1', 't-node-2', 't-node-3', 't-node-4']);
  });

  it('only uses outlines a person can pick', () => {
    const shapes = SHAPE_TYPES.map((shape, i) => ({ id: `s${i}`, text: shape, shape }));
    const { document } = recognitionToDiagram(recognition({ nodes: shapes }));
    expect(document.nodes.map((n) => n.data.shapeType)).toEqual([...SHAPE_TYPES]);
  });

  it('makes Connectors with both ends, arrow direction and label', () => {
    const { document } = recognitionToDiagram(FLOW, { idPrefix: 't' });
    expect(document.edges.map((e) => [e.source, e.target, e.data?.label, e.data?.arrowEnd])).toEqual([
      ['t-node-1', 't-node-2', undefined, true],
      ['t-node-2', 't-node-3', '是', true],
      ['t-node-2', 't-node-4', 'No', false],
    ]);
    expect(document.edges[1].data).toMatchObject({ labelT: 0.5, labelPlacement: 'on-line' });
  });

  it('leaves out Connectors that point at nothing, and says so', () => {
    const { document, skipped } = recognitionToDiagram(
      recognition({ nodes: [{ id: 'a', text: 'A', shape: 'rectangle' }], edges: [{ from: 'a', to: 'zzz', directed: true }] })
    );
    expect(document.edges).toEqual([]);
    expect(skipped).toHaveLength(1);
  });

  it('keeps the direction, and lays the nodes out so none overlap', () => {
    const { document } = recognitionToDiagram(FLOW);
    expect(document.diagramOrientation).toBe('LR');
    const [a, b] = document.nodes;
    expect(a.position.x).toBeLessThan(b.position.x);
    const boxes = document.nodes.map((n) => ({ x: n.position.x, y: n.position.y, w: n.width ?? 160, h: n.height ?? 60 }));
    for (const [i, p] of boxes.entries()) {
      for (const q of boxes.slice(i + 1)) {
        const overlap = p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
        expect(overlap).toBe(false);
      }
    }
  });

  it('writes Mermaid that parses, and turns Mermaid sync on', () => {
    // (An undirected Connector WITH a label is written `---|x|`, which the existing Mermaid parser does not read back; not this ticket's.)
    const { document } = recognitionToDiagram({ ...FLOW, edges: FLOW.edges.map((e) => ({ ...e, directed: true })) });
    expect(document.mermaidSyncEnabled).toBe(true);
    expect(document.mermaidCode.startsWith('flowchart LR')).toBe(true);
    expect(validateFlowchartMermaidSyntax(document.mermaidCode)).toBeNull();
    const ast = parseMermaid(document.mermaidCode);
    expect(ast.nodes).toHaveLength(4);
    expect(ast.edges).toHaveLength(3);
    expect(document.mermaidCode).toContain('Is it valid?');
    expect(document.mermaidCode).toContain('儲存 Save');
  });

  it('is deterministic for the same input and prefix', () => {
    const a = recognitionToDiagram(FLOW, { idPrefix: 'x' }).document;
    const b = recognitionToDiagram(FLOW, { idPrefix: 'x' }).document;
    expect(a).toEqual(b);
  });
});

describe('#305 the read-only preview drawing', () => {
  it('has one box per node and one line per Connector, with the line ends on the box borders', async () => {
    const { previewGeometry } = await import('../src/imageToGraphic/previewGeometry.ts');
    const { document } = recognitionToDiagram(FLOW);
    const geometry = previewGeometry(document);
    expect(geometry.nodes).toHaveLength(4);
    expect(geometry.edges).toHaveLength(3);
    const first = geometry.nodes[0];
    const edge = geometry.edges[0];
    const onBorder = edge.from.x === first.x || edge.from.x === first.x + first.w || edge.from.y === first.y || edge.from.y === first.y + first.h;
    expect(onBorder).toBe(true);
    expect(geometry.viewBox.w).toBeGreaterThan(0);
  });
});
