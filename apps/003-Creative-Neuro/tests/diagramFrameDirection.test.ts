import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  allocateMermaidId,
  createStandaloneDiagramPayload,
  mermaidIdPrefixFor,
  parseMermaid,
  reconcileMermaidAST,
  serializeMermaid,
} from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { buildDiagramNodeBarScope } from '../src/components/diagram/diagramBarScopes.ts';
import { NodeFloatingActionBar } from '../src/components/canvas/NodeFloatingActionBar.tsx';
import { createDefaultDiagramDocument } from '../src/engine/index.ts';
import type { DiagramDocument, NeuroNode } from '../src/types/index.ts';

const byId = (d: DiagramDocument, id: string) => d.nodes.find((n) => n.id === id)!;

describe('#95 Frame / Subgraph naming and Mermaid ID', () => {
  it('new Frames get the `sg` Mermaid abbreviation; existing frm_ IDs are left untouched', () => {
    expect(mermaidIdPrefixFor('frame')).toBe('sg');
    const existing = [
      { id: 'cv1', type: 'frame', position: { x: 0, y: 0 }, data: { label: 'Old', mermaidId: 'frm_1' } },
    ] as NeuroNode[];
    expect(allocateMermaidId({ frm: 1 }, existing, 'sg').mermaidId).toBe('sg_1');
    const out = serializeMermaid(existing, []);
    expect(out).toContain('subgraph frm_1 ["Old"]');
  });
});

describe('#95 Mermaid `direction` inside subgraph roundtrip', () => {
  const frame = (dir?: string): NeuroNode[] => [
    { id: 'cv1', type: 'frame', position: { x: 0, y: 0 }, data: { label: 'G', title: 'G', mermaidId: 'sg_1', ...(dir ? { direction: dir as never } : {}) } },
    { id: 'cv2', type: 'shape', parentId: 'cv1', position: { x: 0, y: 0 }, data: { label: 'A', mermaidId: 'rec_1' } },
  ];
  it.each(['TB', 'LR', 'BT', 'RL'])('exports and re-imports direction %s', (dir) => {
    const text = serializeMermaid(frame(dir), []);
    expect(text).toContain(`subgraph sg_1 ["G"]\n    direction ${dir}`);
    const r = reconcileMermaidAST(parseMermaid(text), frame(dir));
    expect(r.nodes.find((n) => n.id === 'cv1')!.data.direction).toBe(dir);
  });
  it('inherit writes no direction line and clears a previously set direction on import', () => {
    expect(serializeMermaid(frame(), [])).not.toContain('direction');
    const r = reconcileMermaidAST(parseMermaid('flowchart TB\n  subgraph sg_1 ["G"]\n    rec_1["A"]\n  end'), frame('LR'));
    expect(r.nodes.find((n) => n.id === 'cv1')!.data.direction).toBeUndefined();
  });
});

describe('#95 Frame Layout direction in the Diagram', () => {
  const setup = () => {
    useProjectStore.getState().resetToSeed();
    const st = useProjectStore.getState();
    const id = st.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const f = st.addDiagramInnerNode(id, { id: 'F', type: 'frame', position: { x: 0, y: 0 }, width: 400, height: 300, data: { label: 'F', title: 'F' } })!;
    const ids = ['a', 'b', 'c'].map((n) =>
      useProjectStore.getState().addDiagramInnerNode(id, { id: n, type: 'shape', position: { x: 10, y: 10 }, parentId: f, data: { label: n } })!);
    ids.slice(0, 2).forEach((s, i) =>
      useProjectStore.getState().addDiagramInnerEdge(id, { source: s, target: ids[i + 1], type: 'smoothstep' }));
    return { id, f };
  };

  it('setDiagramFrameDirection stores the direction, re-lays out children by it, and inherit clears it', () => {
    const { id, f } = setup();
    useProjectStore.getState().setDiagramFrameDirection(id, f, 'LR');
    let doc = useProjectStore.getState().nodes[id].data.diagram!;
    expect(byId(doc, f).data.direction).toBe('LR');
    expect(byId(doc, 'a').position.x).toBeLessThan(byId(doc, 'b').position.x);
    expect(byId(doc, 'a').position.y).toBe(byId(doc, 'b').position.y);
    useProjectStore.getState().setDiagramFrameDirection(id, f, 'TB');
    doc = useProjectStore.getState().nodes[id].data.diagram!;
    expect(byId(doc, 'a').position.y).toBeLessThan(byId(doc, 'b').position.y);
    useProjectStore.getState().setDiagramFrameDirection(id, f, undefined);
    doc = useProjectStore.getState().nodes[id].data.diagram!;
    expect(byId(doc, f).data.direction).toBeUndefined();
  });

  it('the Diagram Floating Action Bar offers the Frame Layout control only for a Frame', () => {
    const doc = createDefaultDiagramDocument({
      nodes: [
        { id: 'F', type: 'frame', position: { x: 0, y: 0 }, width: 300, height: 200, data: { label: 'F', direction: 'LR' } },
        { id: 's', type: 'shape', position: { x: 0, y: 0 }, data: { label: 's' } },
      ] as NeuroNode[],
    });
    const render = (nodeId: string) =>
      renderToStaticMarkup(
        React.createElement(NodeFloatingActionBar, { nodeId, scope: buildDiagramNodeBarScope(['d'], doc, [nodeId], 1) })
      );
    expect(render('F')).toContain('data-testid="action-frame-layout"');
    expect(render('s')).not.toContain('data-testid="action-frame-layout"');
  });
});
