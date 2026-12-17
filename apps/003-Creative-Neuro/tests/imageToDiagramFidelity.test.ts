/**
 * #306 - Frames, style and relative positions when converting a recognition result to a Diagram (spec #253).
 * Pure converter: `recognitionToDiagram`.
 */
import { describe, it, expect } from 'vitest';
import { recognitionToDiagram, normalizeColor } from '../src/imageToGraphic/index.ts';
import { parseMermaid, validateFlowchartMermaidSyntax } from '../src/engine/index.ts';
import type { ImageRecognition, RecognizedNode } from '../src/ai/recognition/index.ts';

const rec = (over: Partial<ImageRecognition> = {}): ImageRecognition => ({ kind: 'diagram', direction: 'TB', nodes: [], edges: [], groups: [], ...over });
const node = (id: string, over: Partial<RecognizedNode> = {}): RecognizedNode => ({ id, text: id, shape: 'rectangle', ...over });
const byLabel = (doc: ReturnType<typeof recognitionToDiagram>['document'], label: string) => doc.nodes.find((n) => n.data.label === label)!;

describe('#306 Frames from groups', () => {
  const GROUPED = rec({
    nodes: [node('a', { groupId: 'g1' }), node('b'), node('c'), node('d')],
    edges: [{ from: 'a', to: 'b', directed: true }, { from: 'b', to: 'd', directed: true }],
    groups: [{ id: 'g1', title: '前端 Frontend', memberIds: ['a', 'b'] }, { id: 'g2', title: 'Backend', memberIds: ['c'] }],
  });

  it('turns a group into a Frame with its title and members', () => {
    const { document, skipped } = recognitionToDiagram(GROUPED, { idPrefix: 't' });
    const frames = document.nodes.filter((n) => n.type === 'frame');
    expect(frames.map((f) => f.data.title)).toEqual(['前端 Frontend', 'Backend']);
    expect(byLabel(document, 'a').parentId).toBe(frames[0].id);
    expect(byLabel(document, 'b').parentId).toBe(frames[0].id);
    expect(byLabel(document, 'c').parentId).toBe(frames[1].id);
    expect(byLabel(document, 'd').parentId).toBeUndefined();
    expect(skipped).toEqual([]);
  });

  it('writes subgraphs in the Mermaid text, and the text parses', () => {
    const { document } = recognitionToDiagram(GROUPED);
    expect(document.mermaidSyncEnabled).toBe(true);
    expect(document.mermaidCode).toContain('subgraph');
    expect(document.mermaidCode).toContain('前端 Frontend');
    expect(validateFlowchartMermaidSyntax(document.mermaidCode ?? '')).toBeNull();
    expect(parseMermaid(document.mermaidCode ?? '').nodes.length).toBeGreaterThan(0);
  });

  it('nests a group inside its parent group', () => {
    const { document } = recognitionToDiagram(
      rec({
        nodes: [node('a'), node('b')],
        groups: [
          { id: 'inner', title: 'Inner', memberIds: ['b'], parentGroupId: 'outer' },
          { id: 'outer', title: 'Outer', memberIds: ['a'] },
        ],
      })
    );
    const outer = document.nodes.find((n) => n.data.title === 'Outer')!;
    const inner = document.nodes.find((n) => n.data.title === 'Inner')!;
    expect(inner.parentId).toBe(outer.id);
    expect(document.nodes.indexOf(outer)).toBeLessThan(document.nodes.indexOf(inner));
    expect(document.mermaidCode?.match(/subgraph/g)).toHaveLength(2);
  });

  it('puts every Frame member inside its Frame also when Auto Layout places them', () => {
    const { document } = recognitionToDiagram(GROUPED);
    const frame = document.nodes.find((n) => n.data.title === 'Backend')!;
    const c = byLabel(document, 'c');
    expect(c.position.x).toBeGreaterThanOrEqual(0);
    expect(c.position.y).toBeGreaterThanOrEqual(0);
    expect(c.position.x + (c.width ?? 0)).toBeLessThanOrEqual(frame.width ?? 0);
    expect(c.position.y + (c.height ?? 0)).toBeLessThanOrEqual(frame.height ?? 0);
  });

  it('skips and reports contradictory groups but still converts', () => {
    const { document, skipped } = recognitionToDiagram(
      rec({
        nodes: [node('a'), node('b')],
        groups: [
          { id: 'g1', title: 'One', memberIds: ['a', 'ghost'] },
          { id: 'g2', title: 'Two', memberIds: ['a', 'b'], parentGroupId: 'nope' },
          { id: 'g3', title: 'Empty', memberIds: [] },
          { id: 'g1', title: 'Again', memberIds: ['b'] },
          { id: 'x', title: 'X', memberIds: [], parentGroupId: 'y' },
          { id: 'y', title: 'Y', memberIds: [], parentGroupId: 'x' },
        ],
      })
    );
    const titles = document.nodes.filter((n) => n.type === 'frame').map((n) => n.data.title);
    expect(titles).toEqual(['One', 'Two']);
    expect(byLabel(document, 'a').parentId).toBe(document.nodes.find((n) => n.data.title === 'One')!.id);
    expect(byLabel(document, 'b').parentId).toBe(document.nodes.find((n) => n.data.title === 'Two')!.id);
    const text = skipped.join('\n');
    for (const needle of ['ghost', '"a" is in groups', '"nope"', '"g3" has no members', 'duplicate group id "g1"', 'inside itself']) expect(text).toContain(needle);
  });

  it('applies group fill and border to the Frame', () => {
    const { document } = recognitionToDiagram(rec({ nodes: [node('a')], groups: [{ id: 'g', title: 'G', memberIds: ['a'], fill: '#FFEEDD', borderColor: '#336699' }] }));
    expect(document.nodes.find((n) => n.type === 'frame')!.data).toMatchObject({ backgroundColor: '#ffeedd', borderColor: '#336699' });
  });
});

describe('#306 style', () => {
  it('maps fill, text color, border color / width / style to the existing Style fields', () => {
    const { document, skipped } = recognitionToDiagram(
      rec({ nodes: [node('a', { fill: '#fff3bf', textColor: '#111', borderColor: '#F08C00', borderWidth: 3, borderStyle: 'dashed' })] })
    );
    expect(document.nodes[0].data).toMatchObject({ backgroundColor: '#fff3bf', color: '#111111', borderColor: '#f08c00', borderWidth: 3, borderStyle: 'dashed' });
    expect(skipped).toEqual([]);
  });

  it('chooses a readable text color on a dark fill when the picture gave none', () => {
    const { document } = recognitionToDiagram(rec({ nodes: [node('a', { fill: '#1e3a8a' }), node('b', { fill: '#fef08a' })] }));
    expect(document.nodes[0].data.color).toBe('#ffffff');
    expect(document.nodes[1].data.color).toBe('#0f172a');
  });

  it('maps Connector line style, color and width', () => {
    const { document } = recognitionToDiagram(
      rec({ nodes: [node('a'), node('b')], edges: [{ from: 'a', to: 'b', directed: true, lineStyle: 'dotted', color: '#E03131', width: 99 }] })
    );
    expect(document.edges[0].data).toMatchObject({ lineStyle: 'dotted', color: '#e03131', strokeWidth: 8 });
  });

  it('leaves defaults for what was not shown, and reports values it cannot map', () => {
    const plain = recognitionToDiagram(rec({ nodes: [node('a')] })).document.nodes[0].data;
    const { document, skipped } = recognitionToDiagram(
      rec({
        nodes: [node('a', { fill: 'salmon', borderStyle: 'double' as never })],
        edges: [],
      })
    );
    expect(document.nodes[0].data.backgroundColor).toBe(plain.backgroundColor);
    expect(document.nodes[0].data.borderStyle).toBe(plain.borderStyle);
    expect(skipped.join('\n')).toContain('"salmon"');
    expect(skipped.join('\n')).toContain('"double"');
  });

  it('normalizes colors', () => {
    expect(normalizeColor('#ABC')).toBe('#aabbcc');
    expect(normalizeColor('#AABBCC80')).toBe('#aabbcc');
    expect(normalizeColor('red')).toBeUndefined();
    expect(normalizeColor(5)).toBeUndefined();
  });
});

describe('#306 relative positions', () => {
  const POSITIONED = rec({
    nodes: [node('a', { x: 0.1, y: 0.1 }), node('b', { x: 0.6, y: 0.1 }), node('c', { x: 0.1, y: 0.7 }), node('d', { x: 0.6, y: 0.7 })],
    edges: [{ from: 'a', to: 'd', directed: true }],
  });

  it('keeps the arrangement of the picture (left of, above)', () => {
    const { document, skipped } = recognitionToDiagram(POSITIONED);
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((l) => byLabel(document, l).position);
    expect(a.x).toBeLessThan(b.x);
    expect(a.y).toBe(b.y);
    expect(a.y).toBeLessThan(c.y);
    expect(c.x).toBe(a.x);
    expect(d.x).toBe(b.x);
    expect(skipped).toEqual([]);
  });

  it('is deterministic and does not use Auto Layout when every node has a position', () => {
    const first = recognitionToDiagram(POSITIONED, { idPrefix: 'p' }).document;
    const second = recognitionToDiagram(POSITIONED, { idPrefix: 'p' }).document;
    expect(second).toEqual(first);
    // Auto Layout would put the unconnected b and c in a column / row of its own; the picture's grid is kept.
    expect(byLabel(first, 'b').position.y).toBe(byLabel(first, 'a').position.y);
  });

  it('spreads out nodes that would overlap, keeping their order', () => {
    const { document } = recognitionToDiagram(rec({ nodes: [node('a', { x: 0.1, y: 0.1 }), node('b', { x: 0.11, y: 0.1 }), node('c', { x: 0.12, y: 0.1 })] }));
    const [a, b, c] = ['a', 'b', 'c'].map((l) => byLabel(document, l));
    expect(b.position.x).toBeGreaterThanOrEqual(a.position.x + (a.width ?? 0));
    expect(c.position.x).toBeGreaterThanOrEqual(b.position.x + (b.width ?? 0));
  });

  it('falls back to Auto Layout when a node has no position, and says so', () => {
    const { document, skipped } = recognitionToDiagram(rec({ nodes: [node('a', { x: 0.1, y: 0.1 }), node('b')], edges: [{ from: 'a', to: 'b', directed: true }] }));
    expect(byLabel(document, 'b').position).not.toEqual({ x: 0, y: 0 });
    expect(skipped.join('\n')).toContain('Auto Layout');
    expect(rec({ nodes: [node('a'), node('b')] }).nodes.every((n) => n.x === undefined)).toBe(true);
    expect(recognitionToDiagram(rec({ nodes: [node('a'), node('b')] })).skipped).toEqual([]);
  });

  it('treats out-of-range positions as missing', () => {
    const { skipped } = recognitionToDiagram(rec({ nodes: [node('a', { x: 2, y: 0.1 }), node('b', { x: 0.5, y: 0.5 })] }));
    expect(skipped.join('\n')).toContain('Auto Layout');
  });

  it('places Frame members relative to their Frame, around the picture positions', () => {
    const { document } = recognitionToDiagram(
      rec({
        nodes: [node('a', { x: 0.1, y: 0.2 }), node('b', { x: 0.4, y: 0.2 }), node('c', { x: 0.8, y: 0.6 })],
        groups: [{ id: 'g', title: 'G', memberIds: ['a', 'b'] }],
      })
    );
    const frame = document.nodes.find((n) => n.type === 'frame')!;
    const [a, b] = [byLabel(document, 'a'), byLabel(document, 'b')];
    expect(a.parentId).toBe(frame.id);
    for (const member of [a, b]) {
      expect(member.position.x).toBeGreaterThanOrEqual(0);
      expect(member.position.y).toBeGreaterThanOrEqual(0);
      expect(member.position.x + (member.width ?? 0)).toBeLessThanOrEqual(frame.width ?? 0);
      expect(member.position.y + (member.height ?? 0)).toBeLessThanOrEqual(frame.height ?? 0);
    }
    expect(a.position.x).toBeLessThan(b.position.x);
    const c = byLabel(document, 'c');
    expect(frame.position.x + (frame.width ?? 0)).toBeLessThanOrEqual(c.position.x + 1);
    expect(validateFlowchartMermaidSyntax(document.mermaidCode ?? '')).toBeNull();
  });
});
