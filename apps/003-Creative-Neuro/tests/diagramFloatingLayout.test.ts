import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createStandaloneDiagramPayload } from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { DiagramAutoLayoutControls } from '../src/components/diagram/DiagramAutoLayoutControls.tsx';
import {
  applyDiagramElkLayout,
  buildDiagramInnerNode,
  createDefaultDiagramDocument,
} from '../src/engine/index.ts';
import type { DiagramDocument, NeuroNode } from '../src/types/index.ts';

const mk = (id: string, x: number, y: number, extra: Partial<NeuroNode> = {}) =>
  buildDiagramInnerNode({
    id, type: 'shape', position: { x, y }, width: 120, height: 50, data: { label: id }, ...extra,
  });
const edge = (id: string, source: string, target: string) => ({ id, source, target, type: 'smoothstep' as const });
const box = (n: NeuroNode) => ({ x: n.position.x, y: n.position.y, w: n.width ?? 160, h: n.height ?? 60 });
const overlap = (a: NeuroNode, b: NeuroNode) => {
  const p = box(a), q = box(b);
  return p.x < q.x + q.w && p.x + p.w > q.x && p.y < q.y + q.h && p.y + p.h > q.y;
};
const byId = (d: DiagramDocument, id: string) => d.nodes.find((n) => n.id === id)!;

describe('#84 Floating handling in Diagram Auto Layout', () => {
  it('defaults to "leave" and old documents without the field behave as "leave"', () => {
    expect(createDefaultDiagramDocument().floatingLayout).toBe('leave');
    const legacy = createDefaultDiagramDocument({ nodes: [mk('f', 7, 9)] });
    delete (legacy as Partial<DiagramDocument>).floatingLayout;
    const out = applyDiagramElkLayout(legacy);
    expect(byId(out, 'f').position).toEqual({ x: 7, y: 9 });
  });

  it('leave: Floating object stays put and the connected graph does not land on it', () => {
    // Floating sits exactly where ELK would put the first layer
    const doc = createDefaultDiagramDocument({
      nodes: [mk('a', 0, 0), mk('b', 0, 0), mk('f', 100, 100)],
      edges: [edge('e1', 'a', 'b')],
    });
    const out = applyDiagramElkLayout(doc);
    expect(byId(out, 'f').position).toEqual({ x: 100, y: 100 });
    expect(overlap(byId(out, 'a'), byId(out, 'f'))).toBe(false);
    expect(overlap(byId(out, 'b'), byId(out, 'f'))).toBe(false);
  });

  it('a node whose only edge was removed is Floating; a connected one is not', () => {
    const connected = createDefaultDiagramDocument({
      nodes: [mk('a', 0, 0), mk('b', 0, 0)],
      edges: [edge('e1', 'a', 'b')],
    });
    const moved = applyDiagramElkLayout(connected);
    expect(byId(moved, 'a').position).not.toEqual({ x: 0, y: 0 }); // laid out, not floating
    const disconnected = createDefaultDiagramDocument({
      nodes: [mk('a', 30, 40), mk('b', 300, 400)], edges: [],
    });
    const out = applyDiagramElkLayout(disconnected);
    expect(byId(out, 'a').position).toEqual({ x: 30, y: 40 });
    expect(byId(out, 'b').position).toEqual({ x: 300, y: 400 });
  });

  it('gather: Floating objects are placed in a free grid block, clear of laid-out, locked and frame objects', () => {
    const locked = mk('lk', 100, 400, { locked: true });
    const frame = buildDiagramInnerNode({
      id: 'fr', type: 'frame', position: { x: 500, y: 0 }, width: 300, height: 200, data: { label: 'F' },
    });
    const floats = ['f1', 'f2', 'f3', 'f4'].map((id, i) => mk(id, 10 + i, 10));
    const doc = createDefaultDiagramDocument({
      floatingLayout: 'gather',
      nodes: [mk('a', 0, 0), mk('b', 0, 0), locked, frame, ...floats],
      edges: [edge('e1', 'a', 'b')],
    });
    const out = applyDiagramElkLayout(doc);
    expect(byId(out, 'lk').position).toEqual({ x: 100, y: 400 });
    const others = ['a', 'b', 'lk', 'fr'].map((id) => byId(out, id));
    const fl = ['f1', 'f2', 'f3', 'f4'].map((id) => byId(out, id));
    for (const f of fl) for (const o of others) expect(overlap(f, o)).toBe(false);
    for (let i = 0; i < fl.length; i += 1)
      for (let j = i + 1; j < fl.length; j += 1) expect(overlap(fl[i], fl[j])).toBe(false);
    // tidy grid: 4 objects -> 2 distinct x columns and 2 distinct y rows
    expect(new Set(fl.map((n) => n.position.x)).size).toBe(2);
    expect(new Set(fl.map((n) => n.position.y)).size).toBe(2);
  });

  it('gather never moves a locked Floating object', () => {
    const doc = createDefaultDiagramDocument({
      floatingLayout: 'gather',
      nodes: [mk('a', 0, 0), mk('b', 0, 0), mk('lf', 900, 900, { locked: true })],
      edges: [edge('e1', 'a', 'b')],
    });
    expect(byId(applyDiagramElkLayout(doc), 'lf').position).toEqual({ x: 900, y: 900 });
  });

  it('store: setDiagramFloatingLayout gathers, and Continuous re-layouts keep gathering', () => {
    useProjectStore.getState().resetToSeed();
    const st = useProjectStore.getState();
    const id = st.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const a = st.addDiagramInnerNode(id, { id: 'a', type: 'shape', position: { x: 0, y: 0 }, data: { label: 'A' } })!;
    const b = st.addDiagramInnerNode(id, { id: 'b', type: 'shape', position: { x: 0, y: 0 }, data: { label: 'B' } })!;
    st.addDiagramInnerNode(id, { id: 'fl', type: 'shape', position: { x: 5, y: 5 }, data: { label: 'F' } });
    st.addDiagramInnerEdge(id, { source: a, target: b, type: 'smoothstep' });
    useProjectStore.getState().setDiagramFloatingLayout(id, 'gather');
    const doc1 = useProjectStore.getState().nodes[id].data.diagram!;
    expect(doc1.floatingLayout).toBe('gather');
    const fl1 = byId(doc1, 'fl');
    expect(fl1.position).not.toEqual({ x: 5, y: 5 });
    useProjectStore.getState().setDiagramContinuousLayout(id, true);
    const c = useProjectStore.getState().addDiagramInnerNode(id, { id: 'c', type: 'shape', position: { x: 3, y: 3 }, data: { label: 'C' } })!;
    const doc2 = useProjectStore.getState().nodes[id].data.diagram!;
    for (const f of ['fl', c]) for (const o of ['a', 'b']) expect(overlap(byId(doc2, f), byId(doc2, o))).toBe(false);
    expect(byId(doc2, 'c').position).not.toEqual({ x: 3, y: 3 });
  });

  it('Auto Layout Pop-out Menu exposes the Floating option (leave / gather)', () => {
    const html = renderToStaticMarkup(
      React.createElement(DiagramAutoLayoutControls, {
        diagramPath: ['d'], doc: createDefaultDiagramDocument(), isDark: false, initialMenuOpen: true,
      })
    );
    expect(html).toContain('data-testid="diagram-floating-leave"');
    expect(html).toContain('data-testid="diagram-floating-gather"');
  });
});
