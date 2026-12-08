/**
 * #99 Node copy / paste: pure serialize / deserialize, paste placement and cross-type conversion
 * (Page / Diagram / MindMap). Public seam: src/utils/nodeClipboard.ts (no store, no DOM).
 */
import { describe, it, expect } from 'vitest';
import type {
  MindMapDocument,
  NeuroEdge,
  NeuroNode,
} from '../src/types/index.ts';
import { createDefaultMindMapDocument } from '../src/engine/mindmap/mindmapDocumentEngine.ts';
import {
  NODE_CLIPBOARD_KIND,
  buildCanvasClip,
  buildMindMapClip,
  describePasteNotice,
  mindMapCopyLoss,
  parseNodeClip,
  planCanvasPaste,
  planMindMapPaste,
  applyMindMapPaste,
  serializeNodeClip,
} from '../src/utils/nodeClipboard.ts';

const shape = (id: string, x: number, y: number, extra: Partial<NeuroNode> = {}): NeuroNode => ({
  id,
  type: 'shape',
  position: { x, y },
  width: 100,
  height: 50,
  zIndex: 1,
  data: { label: id, shapeType: 'rounded' },
  ...extra,
});
const edge = (id: string, source: string, target: string): NeuroEdge => ({
  id,
  source,
  target,
  type: 'smoothstep',
  data: { arrowEnd: true, routingType: 'smoothstep' },
});

const PAGE = { kind: 'page' as const };
const DIAGRAM = { kind: 'diagram' as const };

describe('buildCanvasClip', () => {
  it('includes Frame descendants and only connectors with both ends in the selection', () => {
    const nodes = [
      shape('f', 100, 100, { type: 'frame', width: 400, height: 300, data: { label: 'F', title: 'F' } }),
      shape('k1', 20, 30, { parentId: 'f', extent: 'parent' }),
      shape('k2', 200, 30, { parentId: 'f' }),
      shape('out', 700, 100),
      shape('solo', 900, 100),
    ];
    const edges = [edge('e1', 'k1', 'k2'), edge('e2', 'k1', 'out'), edge('e3', 'out', 'solo')];

    const clip = buildCanvasClip(nodes, edges, ['f']);
    expect(clip).not.toBeNull();
    expect(clip!.kind).toBe(NODE_CLIPBOARD_KIND);
    expect(clip!.origin).toBe('canvas');
    expect(clip!.nodes.map((n) => n.id).sort()).toEqual(['f', 'k1', 'k2']);
    expect(clip!.edges.map((e) => e.id)).toEqual(['e1']);

    const both = buildCanvasClip(nodes, edges, ['k1', 'out']);
    expect(both!.edges.map((e) => e.id)).toEqual(['e2']);
  });

  it('stores a selected node that lives inside a Frame at its absolute position and detaches it', () => {
    const nodes = [
      shape('f', 100, 100, { type: 'frame', width: 400, height: 300 }),
      shape('k1', 20, 30, { parentId: 'f', extent: 'parent' }),
    ];
    const clip = buildCanvasClip(nodes, [], ['k1'])!;
    const k1 = clip.nodes.find((n) => n.id === 'k1')!;
    expect(k1.position).toEqual({ x: 120, y: 130 });
    expect(k1.parentId).toBeUndefined();
    expect(k1.extent).toBeUndefined();
  });

  it('returns null for an empty or unknown selection and strips transient state', () => {
    const nodes = [shape('a', 0, 0, { selected: true, dragging: true, measured: { width: 1, height: 1 } })];
    expect(buildCanvasClip(nodes, [], [])).toBeNull();
    expect(buildCanvasClip(nodes, [], ['ghost'])).toBeNull();
    const clip = buildCanvasClip(nodes, [], ['a'])!;
    expect(clip.nodes[0].selected).toBeUndefined();
    expect(clip.nodes[0].dragging).toBeUndefined();
    expect(clip.nodes[0].measured).toBeUndefined();
  });
});

describe('serializeNodeClip / parseNodeClip', () => {
  it('round-trips a payload and recognises the versioned marker', () => {
    const clip = buildCanvasClip([shape('a', 0, 0)], [], ['a'])!;
    const text = serializeNodeClip(clip);
    expect(parseNodeClip(text)).toEqual(clip);
    expect(JSON.parse(text).kind).toBe('creative-neuro/nodes');
    expect(JSON.parse(text).version).toBe(1);
  });

  it('ignores foreign clipboard text, other versions and the Page clipboard payload', () => {
    expect(parseNodeClip('hello world')).toBeNull();
    expect(parseNodeClip('')).toBeNull();
    expect(parseNodeClip('{"a":1}')).toBeNull();
    expect(parseNodeClip(JSON.stringify({ kind: 'creative-neuro/page', version: 1, page: {}, nodes: {}, edges: {} }))).toBeNull();
    const clip = buildCanvasClip([shape('a', 0, 0)], [], ['a'])!;
    expect(parseNodeClip(JSON.stringify({ ...clip, version: 2 }))).toBeNull();
    expect(parseNodeClip(JSON.stringify({ ...clip, nodes: 'nope' }))).toBeNull();
    expect(parseNodeClip(JSON.stringify({ ...clip, origin: 'weird' }))).toBeNull();
  });
});

describe('planCanvasPaste placement', () => {
  const clip = () =>
    buildCanvasClip(
      [
        shape('a', 0, 0, { data: { label: 'A', groupId: 'g1', mermaidId: 'rec_1' }, groupId: 'g1' }),
        shape('b', 200, 100, { data: { label: 'B', groupId: 'g1' }, groupId: 'g1' }),
      ],
      [edge('e', 'a', 'b')],
      ['a', 'b']
    )!;

  it('gives every object, connector and group fresh ids and keeps the structure', () => {
    const plan = planCanvasPaste(clip(), PAGE, { x: 1000, y: 1000 }, []);
    expect(plan.nodes).toHaveLength(2);
    expect(plan.nodes.map((n) => n.id)).not.toContain('a');
    expect(plan.nodes.map((n) => n.id)).not.toContain('b');
    expect(new Set(plan.nodes.map((n) => n.id)).size).toBe(2);
    expect(plan.edges).toHaveLength(1);
    const ids = plan.nodes.map((n) => n.id);
    expect(ids).toContain(plan.edges[0].source);
    expect(ids).toContain(plan.edges[0].target);
    expect(plan.edges[0].id).not.toBe('e');
    const gids = new Set(plan.nodes.map((n) => n.groupId));
    expect(gids.size).toBe(1);
    expect([...gids][0]).not.toBe('g1');
    expect(plan.nodes[0].data.groupId).toBe(plan.nodes[0].groupId);
    // Mermaid IDs are re-allocated by the target, never copied
    expect(plan.nodes.every((n) => n.data.mermaidId === undefined)).toBe(true);
  });

  it('centres the pasted bounding box on the anchor', () => {
    const plan = planCanvasPaste(clip(), PAGE, { x: 1000, y: 1000 }, []);
    const xs = plan.nodes.map((n) => n.position.x);
    const ys = plan.nodes.map((n) => n.position.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...plan.nodes.map((n) => n.position.x + (n.width ?? 0)));
    const minY = Math.min(...ys);
    const maxY = Math.max(...plan.nodes.map((n) => n.position.y + (n.height ?? 0)));
    expect((minX + maxX) / 2).toBeCloseTo(1000);
    expect((minY + maxY) / 2).toBeCloseTo(1000);
  });

  it('stacks pasted objects above everything that already exists', () => {
    const existing = [shape('x', 0, 0, { zIndex: 40 })];
    const plan = planCanvasPaste(clip(), PAGE, { x: 1000, y: 1000 }, existing);
    expect(Math.min(...plan.nodes.map((n) => n.zIndex ?? 0))).toBeGreaterThan(40);
  });

  it('keeps Frame descendants relative to their (new) Frame and re-parents them', () => {
    const framed = buildCanvasClip(
      [
        shape('f', 100, 100, { type: 'frame', width: 400, height: 300, data: { label: 'F', title: 'F' } }),
        shape('k', 20, 30, { parentId: 'f', extent: 'parent' }),
      ],
      [],
      ['f']
    )!;
    const plan = planCanvasPaste(framed, PAGE, { x: 2000, y: 2000 }, []);
    const f = plan.nodes.find((n) => n.type === 'frame')!;
    const k = plan.nodes.find((n) => n.type === 'shape')!;
    expect(k.parentId).toBe(f.id);
    expect(k.position).toEqual({ x: 20, y: 30 });
    expect(plan.rootIds).toEqual([f.id]);
    expect(f.position).toEqual({ x: 1800, y: 1850 });
  });

  it('a pasted object whose centre lands on an expanded Frame becomes its child (Frame-relative)', () => {
    const frame = shape('F', 1000, 1000, { type: 'frame', width: 600, height: 400, data: { label: 'F', title: 'F' } });
    const solo = buildCanvasClip([shape('a', 0, 0)], [], ['a'])!;
    const plan = planCanvasPaste(solo, PAGE, { x: 1300, y: 1200 }, [frame]);
    expect(plan.nodes[0].parentId).toBe('F');
    expect(plan.nodes[0].position).toEqual({ x: 250, y: 175 });
    expect(plan.nodes[0].zIndex).toBeGreaterThan(frame.zIndex ?? 0);
  });

  it('does not adopt into a folded Frame, and grows an adopting Frame (reported as updated)', () => {
    const folded = shape('F', 1000, 1000, { type: 'frame', width: 600, height: 400, data: { label: 'F', collapsed: true } });
    const solo = buildCanvasClip([shape('a', 0, 0)], [], ['a'])!;
    expect(planCanvasPaste(solo, PAGE, { x: 1300, y: 1200 }, [folded]).nodes[0].parentId).toBeUndefined();

    const tight = shape('F', 1000, 1000, { type: 'frame', width: 300, height: 200, data: { label: 'F' } });
    const plan = planCanvasPaste(solo, PAGE, { x: 1280, y: 1180 }, [tight]);
    expect(plan.nodes[0].parentId).toBe('F');
    const grown = plan.updatedExisting.find((n) => n.id === 'F');
    expect(grown).toBeDefined();
    expect((grown!.width ?? 0) >= 300).toBe(true);
  });

  it('pasted roots never adopt one another', () => {
    const two = buildCanvasClip(
      [
        shape('F', 0, 0, { type: 'frame', width: 500, height: 400, data: { label: 'F' } }),
        shape('a', 100, 100),
      ],
      [],
      ['F', 'a']
    )!;
    const plan = planCanvasPaste(two, PAGE, { x: 3000, y: 3000 }, []);
    expect(plan.nodes.every((n) => n.parentId === undefined)).toBe(true);
    expect(plan.rootIds).toHaveLength(2);
  });
});

describe('Page <-> Diagram support filtering', () => {
  const mixed = () =>
    buildCanvasClip(
      [
        shape('s', 0, 0),
        shape('card', 200, 0, { type: 'pageCard', data: { label: 'Card', targetPageId: 'p' } }),
        shape('img', 400, 0, { type: 'image', data: { label: 'Img', assetId: 'asset-1' } }),
      ],
      [edge('e1', 's', 'card'), edge('e2', 's', 'img')],
      ['s', 'card', 'img']
    )!;

  it('Diagram skips Page-only cards, keeps the rest and reports what was skipped', () => {
    const plan = planCanvasPaste(mixed(), DIAGRAM, { x: 500, y: 500 }, []);
    expect(plan.nodes.map((n) => n.type).sort()).toEqual(['image', 'shape']);
    expect(plan.edges).toHaveLength(1);
    expect(plan.skipped).toEqual([{ type: 'pageCard', count: 1 }]);
    expect(describePasteNotice(plan.nodes.length, plan.skipped)).toMatch(/pageCard/);
  });

  it('Page keeps everything', () => {
    const plan = planCanvasPaste(mixed(), PAGE, { x: 500, y: 500 }, []);
    expect(plan.nodes).toHaveLength(3);
    expect(plan.skipped).toEqual([]);
  });

  it('a Pure Mermaid Diagram only accepts Mermaid-scope objects', () => {
    const plan = planCanvasPaste(mixed(), { kind: 'diagram', pureMermaidType: 'flowchart' }, { x: 500, y: 500 }, []);
    expect(plan.nodes.map((n) => n.type)).toEqual(['shape']);
    expect(plan.skipped.map((s) => s.type).sort()).toEqual(['image', 'pageCard']);
  });

  it('skipping a Frame keeps its children, now at absolute positions', () => {
    const clip = buildCanvasClip(
      [
        shape('f', 100, 100, { type: 'frame', width: 400, height: 300 }),
        shape('k', 20, 30, { parentId: 'f' }),
        shape('card', 0, 0, { type: 'pageCard', data: { label: 'Card' } }),
      ],
      [],
      ['f', 'card']
    )!;
    const plan = planCanvasPaste(clip, { kind: 'diagram', pureMermaidType: 'flowchart' }, { x: 0, y: 0 }, []);
    // frames are in scope; only the card is skipped
    expect(plan.nodes.map((n) => n.type).sort()).toEqual(['frame', 'shape']);
    const noFrames = planCanvasPaste(
      clip,
      { kind: 'diagram', pureMermaidType: 'sequence' },
      { x: 0, y: 0 },
      []
    );
    expect(noFrames.nodes).toHaveLength(0);
    expect(describePasteNotice(0, noFrames.skipped)).toMatch(/Nothing/i);
  });
});

const mindmapDoc = (): MindMapDocument => {
  const base = createDefaultMindMapDocument({ initialLabel: 'Root' });
  const root = base.nodes[0];
  const mk = (id: string, label: string, x: number, y: number): NeuroNode => ({
    id,
    type: 'shape',
    position: { x, y },
    width: 120,
    height: 40,
    data: { label, shapeType: 'rounded', mindMapLayout: 'left-to-right' },
  });
  const branch = (id: string, s: string, t: string): NeuroEdge => ({
    id,
    source: s,
    target: t,
    type: 'bezier',
    data: { edgeKind: 'branch', routingType: 'bezier', arrowEnd: false },
  });
  return {
    ...base,
    autoLayout: false,
    nodes: [root, mk('c1', 'C1', 300, 0), mk('c2', 'C2', 300, 100), mk('g1', 'G1', 500, 0), mk('other', 'Other', 300, 300)],
    edges: [
      branch('b0', root.id, 'c1'),
      branch('b1', root.id, 'c2'),
      branch('b2', 'c1', 'g1'),
      branch('b3', root.id, 'other'),
    ],
  };
};

describe('MindMap clip', () => {
  it('copying a node always includes all descendants', () => {
    const clip = buildMindMapClip(mindmapDoc(), ['c1'])!;
    expect(clip.origin).toBe('mindmap');
    expect(clip.nodes.map((n) => n.id).sort()).toEqual(['c1', 'g1']);
    expect(clip.edges.map((e) => e.id)).toEqual(['b2']);
  });

  it('MindMap -> MindMap: a selected target makes the pasted root its child', () => {
    const doc = mindmapDoc();
    const clip = buildMindMapClip(doc, ['c1'])!;
    const plan = planMindMapPaste(clip);
    expect(plan.nodes).toHaveLength(2);
    expect(plan.rootIds).toHaveLength(1);
    const next = applyMindMapPaste(doc, plan, 'c2', { x: 0, y: 0 });
    expect(next.nodes).toHaveLength(doc.nodes.length + 2);
    const rootId = plan.rootIds[0];
    const attach = next.edges.find((e) => e.source === 'c2' && e.target === rootId);
    expect(attach?.data?.edgeKind).toBe('branch');
    const pasted = next.nodes.find((n) => n.id === rootId)!;
    expect(pasted.data.isMindMapRoot).toBeFalsy();
    expect(pasted.data.isFloating).toBeFalsy();
    // the internal branch survives with remapped ids
    const kidEdge = next.edges.find((e) => e.source === rootId);
    expect(kidEdge).toBeDefined();
    expect(kidEdge!.id).not.toBe('b2');
  });

  it('MindMap -> MindMap: with no selected target the pasted root is a Floating node at the anchor', () => {
    const doc = mindmapDoc();
    const clip = buildMindMapClip(doc, ['c1'])!;
    const plan = planMindMapPaste(clip);
    const next = applyMindMapPaste(doc, plan, null, { x: 900, y: 700 });
    const pasted = next.nodes.find((n) => n.id === plan.rootIds[0])!;
    expect(pasted.data.isFloating).toBe(true);
    expect(pasted.data.isMindMapRoot).toBe(true);
    expect(pasted.data.isMainRoot).toBeFalsy();
    expect(next.edges.some((e) => e.target === pasted.id)).toBe(false);
    const all = next.nodes.filter((n) => plan.nodes.some((p) => p.id === n.id));
    const minX = Math.min(...all.map((n) => n.position.x));
    const maxX = Math.max(...all.map((n) => n.position.x + (n.width ?? 0)));
    expect((minX + maxX) / 2).toBeCloseTo(900);
  });

  it('never clones the Main root flag', () => {
    const doc = mindmapDoc();
    const rootId = doc.mainRootId!;
    const clip = buildMindMapClip(doc, [rootId])!;
    const plan = planMindMapPaste(clip);
    const next = applyMindMapPaste(doc, plan, null, { x: 0, y: 0 });
    expect(next.nodes.filter((n) => n.data.isMainRoot)).toHaveLength(1);
    expect(next.mainRootId).toBe(rootId);
  });

  it('MindMap -> Page / Diagram: the tree becomes directed connectors on generic nodes', () => {
    const doc = mindmapDoc();
    const clip = buildMindMapClip(doc, ['c1'])!;
    for (const target of [PAGE, DIAGRAM]) {
      const plan = planCanvasPaste(clip, target, { x: 400, y: 400 }, []);
      expect(plan.nodes).toHaveLength(2);
      expect(plan.edges).toHaveLength(1);
      const e = plan.edges[0];
      const byLabel = (l: string) => plan.nodes.find((n) => n.data.label === l)!;
      expect(e.source).toBe(byLabel('C1').id);
      expect(e.target).toBe(byLabel('G1').id);
      expect(e.data?.arrowEnd).toBe(true);
      expect(e.data?.edgeKind).toBeUndefined();
      for (const n of plan.nodes) {
        expect(n.data.isMindMapRoot).toBeUndefined();
        expect(n.data.isFloating).toBeUndefined();
        expect(n.data.mindMapLayout).toBeUndefined();
      }
    }
  });

  it('Page / Diagram -> MindMap: only Text / Shape are carried, others are skipped and reported', () => {
    const clip = buildCanvasClip(
      [
        shape('a', 0, 0),
        shape('t', 300, 0, { type: 'text', data: { label: 'T' } }),
        shape('fr', 0, 300, { type: 'frame', width: 300, height: 200 }),
        shape('ln', 0, 600, { type: 'line' }),
      ],
      [],
      ['a', 't', 'fr', 'ln']
    )!;
    const plan = planMindMapPaste(clip);
    expect(plan.nodes.map((n) => n.type).sort()).toEqual(['shape', 'text']);
    expect(plan.skipped.map((s) => s.type).sort()).toEqual(['frame', 'line']);
  });

  it('Page -> MindMap: Frame-contained nodes keep their absolute positions', () => {
    const clip = buildCanvasClip(
      [shape('fr', 1000, 1000, { type: 'frame', width: 400, height: 300 }), shape('k', 20, 30, { parentId: 'fr' })],
      [],
      ['fr']
    )!;
    const plan = planMindMapPaste(clip);
    expect(plan.nodes).toHaveLength(1);
    expect(plan.nodes[0].position).toEqual({ x: 1020, y: 1030 });
    expect(plan.nodes[0].parentId).toBeUndefined();
  });

  it('Page -> MindMap: a tree of connectors becomes parent -> child branches', () => {
    const clip = buildCanvasClip(
      [shape('a', 0, 0), shape('b', 200, 0), shape('c', 200, 100)],
      [edge('e1', 'a', 'b'), edge('e2', 'a', 'c')],
      ['a', 'b', 'c']
    )!;
    const plan = planMindMapPaste(clip);
    expect(plan.edges).toHaveLength(2);
    expect(plan.edges.every((e) => e.data?.edgeKind === 'branch')).toBe(true);
    expect(plan.rootIds).toHaveLength(1);
    const root = plan.nodes.find((n) => n.id === plan.rootIds[0])!;
    expect(root.data.label).toBe('a');
  });

  it('Page -> MindMap: a non-tree (two parents / cycle) drops the connectors and pastes every node as a root', () => {
    const twoParents = buildCanvasClip(
      [shape('a', 0, 0), shape('b', 200, 0), shape('c', 100, 100)],
      [edge('e1', 'a', 'c'), edge('e2', 'b', 'c')],
      ['a', 'b', 'c']
    )!;
    const p1 = planMindMapPaste(twoParents);
    expect(p1.edges).toHaveLength(0);
    expect(p1.rootIds).toHaveLength(3);

    const cycle = buildCanvasClip(
      [shape('a', 0, 0), shape('b', 200, 0)],
      [edge('e1', 'a', 'b'), edge('e2', 'b', 'a')],
      ['a', 'b']
    )!;
    const p2 = planMindMapPaste(cycle);
    expect(p2.edges).toHaveLength(0);
    expect(p2.rootIds).toHaveLength(2);
  });
});

describe('Frame parentage decided by the paste point (multi-root)', () => {
  const twoFar = () =>
    buildCanvasClip([shape('a', 0, 0), shape('b', 1000, 0)], [], ['a', 'b'])!;

  it('every pasted root becomes a child of the expanded Frame under the anchor', () => {
    const frame = shape('F', 4000, -200, { type: 'frame', width: 1600, height: 500, data: { label: 'F' } });
    const plan = planCanvasPaste(twoFar(), PAGE, { x: 4800, y: 0 }, [frame]);
    expect(plan.rootIds).toHaveLength(2);
    expect(plan.nodes.every((n) => n.parentId === 'F')).toBe(true);
    // positions are Frame-relative: bbox centre (550) lands on the anchor => a.x = 4800-550-4000
    const a = plan.nodes.find((n) => n.data.label === 'a')!;
    expect(a.position.x).toBeCloseTo(250);
  });

  it('a root whose own centre lands on a Frame is NOT adopted when the anchor is outside every Frame', () => {
    const frame = shape('F', 5400, -100, { type: 'frame', width: 300, height: 400, data: { label: 'F' } });
    const plan = planCanvasPaste(twoFar(), PAGE, { x: 5000, y: 0 }, [frame]);
    const b = plan.nodes.find((n) => n.data.label === 'b')!;
    expect(b.position.x + 50).toBeGreaterThan(5400); // its centre is over the Frame ...
    expect(plan.nodes.every((n) => n.parentId === undefined)).toBe(true); // ... but the anchor is not
  });

  it('picks the deepest expanded Frame under the anchor', () => {
    const outer = shape('O', 0, 0, { type: 'frame', width: 800, height: 600, data: { label: 'O' } });
    const inner = shape('I', 100, 100, { type: 'frame', width: 300, height: 300, parentId: 'O', data: { label: 'I' } });
    const solo = buildCanvasClip([shape('a', 0, 0)], [], ['a'])!;
    const plan = planCanvasPaste(solo, PAGE, { x: 300, y: 300 }, [outer, inner]);
    expect(plan.nodes[0].parentId).toBe('I');
  });
});

describe('MindMap copy loss and non-tree Page clips', () => {
  it('reports Summary / Boundary that the copy leaves behind', () => {
    const doc = mindmapDoc();
    doc.summaries = [{ id: 's1', parentId: null, siblingIds: ['c1', 'c2'] }];
    doc.boundaries = [{ id: 'bd1', parentId: null, siblingIds: ['c1'] }];
    const clip = buildMindMapClip(doc, ['c1'])!;
    expect(mindMapCopyLoss(doc, clip)).toEqual([
      { type: 'boundary', count: 1 },
      { type: 'summary', count: 1 },
    ]);
    expect(mindMapCopyLoss(doc, buildMindMapClip(doc, ['other'])!)).toEqual([]);
  });

  it('a non-tree Page clip drops its connectors; the nodes become children of the selected node, or Floating when none', () => {
    const doc = mindmapDoc();
    const clip = buildCanvasClip(
      [shape('a', 0, 0), shape('b', 200, 0), shape('c', 100, 100)],
      [edge('e1', 'a', 'c'), edge('e2', 'b', 'c')],
      ['a', 'b', 'c']
    )!;
    const plan = planMindMapPaste(clip);
    const under = applyMindMapPaste(doc, plan, 'c2', { x: 0, y: 0 });
    const pastedIds = plan.nodes.map((n) => n.id);
    expect(under.edges.filter((e) => pastedIds.includes(e.target) && pastedIds.includes(e.source))).toHaveLength(0);
    expect(under.edges.filter((e) => e.source === 'c2' && pastedIds.includes(e.target))).toHaveLength(3);
    const floating = applyMindMapPaste(doc, plan, null, { x: 900, y: 900 });
    expect(floating.edges.filter((e) => pastedIds.includes(e.target))).toHaveLength(0);
    expect(floating.nodes.filter((n) => pastedIds.includes(n.id)).every((n) => n.data.isFloating)).toBe(true);
  });
});

describe('describePasteNotice', () => {
  it('is empty when nothing was skipped and explains skipped types otherwise', () => {
    expect(describePasteNotice(3, [])).toBeNull();
    expect(describePasteNotice(2, [{ type: 'pageCard', count: 1 }])).toMatch(/Pasted 2/);
    expect(describePasteNotice(0, [{ type: 'frame', count: 2 }])).toMatch(/Nothing/i);
  });
});

describe('rendered size', () => {
  it('a node without an explicit size keeps its measured size, so the paste centres exactly on the anchor', () => {
    const n: NeuroNode = { id: 'm', type: 'shape', position: { x: 0, y: 0 }, measured: { width: 142, height: 48 }, data: { label: 'M' } };
    const plan = planCanvasPaste(buildCanvasClip([n], [], ['m'])!, PAGE, { x: 500, y: 500 }, []);
    expect(plan.nodes[0].width).toBe(142);
    expect(plan.nodes[0].position).toEqual({ x: 500 - 71, y: 500 - 24 });
  });
});
