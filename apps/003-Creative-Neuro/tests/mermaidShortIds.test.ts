import { describe, it, expect, beforeEach } from 'vitest';
import {
  allocateMermaidId,
  createStandaloneDiagramPayload,
  mermaidIdPrefixFor,
  parseMermaid,
  reconcileMermaidAST,
  serializeMermaid,
} from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import type { NeuroNode } from '../src/types/index.ts';

describe('#85 Mermaid ID alias (short id = type abbreviation + running number)', () => {
  it('abbreviation table covers every shape type, text and frame', () => {
    expect(mermaidIdPrefixFor('shape', 'rectangle')).toBe('rec');
    expect(mermaidIdPrefixFor('shape', 'rounded')).toBe('rnd');
    expect(mermaidIdPrefixFor('shape', 'circle')).toBe('cir');
    expect(mermaidIdPrefixFor('shape', 'diamond')).toBe('dia');
    expect(mermaidIdPrefixFor('shape', 'cylinder')).toBe('cyl');
    expect(mermaidIdPrefixFor('shape', 'database')).toBe('dbs');
    expect(mermaidIdPrefixFor('shape', 'pill')).toBe('pil');
    expect(mermaidIdPrefixFor('shape', 'stadium')).toBe('std');
    expect(mermaidIdPrefixFor('shape', 'subroutine')).toBe('sub');
    expect(mermaidIdPrefixFor('shape', 'note')).toBe('nte');
    expect(mermaidIdPrefixFor('shape', 'hexagon')).toBe('hex');
    expect(mermaidIdPrefixFor('shape', undefined)).toBe('rec');
    expect(mermaidIdPrefixFor('text')).toBe('txt');
    expect(mermaidIdPrefixFor('frame')).toBe('frm');
  });

  it('allocation skips numbers colliding with existing Mermaid IDs and only increases', () => {
    const existing = [
      { id: 'rec_1', type: 'shape', position: { x: 0, y: 0 }, data: { label: '' } },
    ] as NeuroNode[];
    const a = allocateMermaidId({}, existing, 'rec');
    expect(a.mermaidId).toBe('rec_2');
    expect(a.counters).toEqual({ rec: 2 });
    const b = allocateMermaidId(a.counters, [], 'rec');
    expect(b.mermaidId).toBe('rec_3');
  });

  describe('store', () => {
    beforeEach(() => {
      useProjectStore.getState().resetToSeed();
      useProjectStore.temporal.getState().clear();
    });

    it('new objects get short ids; never reused after deletion; canvas id unchanged', () => {
      const s = useProjectStore.getState();
      const d = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
      const a = s.addDiagramInnerNode(d, { type: 'shape', position: { x: 0, y: 0 }, data: { label: 'A', shapeType: 'rectangle' } })!;
      const b = s.addDiagramInnerNode(d, { type: 'shape', position: { x: 0, y: 0 }, data: { label: 'B', shapeType: 'diamond' } })!;
      const t = s.addDiagramInnerNode(d, { type: 'text', position: { x: 0, y: 0 }, data: { label: 'T' } })!;
      const nodes = () => useProjectStore.getState().nodes[d].data.diagram!.nodes;
      expect(nodes().find((n) => n.id === a)!.data.mermaidId).toBe('rec_1');
      expect(nodes().find((n) => n.id === b)!.data.mermaidId).toBe('dia_1');
      expect(nodes().find((n) => n.id === t)!.data.mermaidId).toBe('txt_1');
      expect(a).not.toBe('rec_1');

      useProjectStore.getState().deleteDiagramSelection(d, { nodeIds: [a], edgeIds: [] });
      const c = useProjectStore.getState().addDiagramInnerNode(d, { type: 'shape', position: { x: 0, y: 0 }, data: { label: 'C', shapeType: 'rectangle' } })!;
      expect(nodes().find((n) => n.id === c)!.data.mermaidId).toBe('rec_2');
      useProjectStore.getState().updateDiagramInnerNode(d, c, { data: { label: 'Renamed' } });
      expect(nodes().find((n) => n.id === c)!.data.mermaidId).toBe('rec_2');
    });

    it('mermaid text uses short ids and edits reconcile keeping position/style/lock', () => {
      const s = useProjectStore.getState();
      const d = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
      const a = s.addDiagramInnerNode(d, { type: 'shape', position: { x: 321, y: 123 }, locked: true, data: { label: 'A', shapeType: 'rectangle', locked: true, backgroundColor: '#ff0000' } })!;
      const b = useProjectStore.getState().addDiagramInnerNode(d, { type: 'shape', position: { x: 5, y: 6 }, data: { label: 'B', shapeType: 'rectangle' } })!;
      useProjectStore.getState().addDiagramInnerEdge(d, { source: a, target: b });
      const text = useProjectStore.getState().syncDiagramCanvasToMermaid(d);
      expect(text).toContain('rec_1["A"]');
      expect(text).toContain('rec_1 --> rec_2');
      expect(text).not.toContain(a);

      const edited = text.replace('rec_1["A"]', 'rec_1["A edited"]') + '\n  rec_9["Imported"]\n  rec_2 --> rec_9';
      const r = useProjectStore.getState().syncDiagramMermaidToCanvas(d, edited);
      expect(r.ok).toBe(true);
      const doc = useProjectStore.getState().nodes[d].data.diagram!;
      const na = doc.nodes.find((n) => n.id === a)!;
      expect(na.data.label).toBe('A edited');
      expect(na.position).toEqual({ x: 321, y: 123 });
      expect(na.locked).toBe(true);
      expect(na.data.backgroundColor).toBe('#ff0000');
      expect(doc.nodes.find((n) => n.id === 'rec_9')).toBeTruthy();
      expect(doc.edges.some((e) => e.source === a && e.target === b)).toBe(true);
    });
  });

  it('legacy nodes without the field keep long ids; imported ids kept', () => {
    const nodes: NeuroNode[] = [
      { id: 'long-legacy-id', type: 'shape', position: { x: 1, y: 2 }, data: { label: 'L' } },
    ];
    expect(serializeMermaid(nodes, [])).toContain('long-legacy-id["L"]');
    const ast = parseMermaid('flowchart TB\n  long-legacy-id["L2"]\n  Foo["F"]');
    const r = reconcileMermaidAST(ast, nodes);
    expect(r.nodes.find((n) => n.id === 'long-legacy-id')!.position).toEqual({ x: 1, y: 2 });
    expect(r.nodes.find((n) => n.id === 'Foo')).toBeTruthy();
  });

  it('serializer + reconcile resolve frames and edges through the alias', () => {
    const nodes: NeuroNode[] = [
      { id: 'cv1', type: 'frame', position: { x: 0, y: 0 }, data: { label: 'G', title: 'G', mermaidId: 'frm_1' } },
      { id: 'cv2', type: 'shape', parentId: 'cv1', position: { x: 7, y: 8 }, data: { label: 'A', shapeType: 'rectangle', mermaidId: 'rec_1' } },
      { id: 'cv3', type: 'shape', position: { x: 9, y: 9 }, data: { label: 'B', mermaidId: 'rec_2' } },
    ];
    const out = serializeMermaid(nodes, [{ id: 'e', source: 'cv2', target: 'cv3' }]);
    expect(out).toContain('subgraph frm_1 ["G"]');
    expect(out).toContain('rec_1["A"]');
    expect(out).toContain('rec_1 --> rec_2');
    const r = reconcileMermaidAST(parseMermaid(out), nodes);
    expect(r.removedNodeIds).toEqual([]);
    const a = r.nodes.find((n) => n.id === 'cv2')!;
    expect(a.parentId).toBe('cv1');
    expect(a.position).toEqual({ x: 7, y: 8 });
    expect(r.edges[0].source).toBe('cv2');
    expect(r.edges[0].target).toBe('cv3');
  });
});
