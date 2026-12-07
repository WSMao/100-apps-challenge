/**
 * #95 Prototype / engine tests: every Frame lays out its children by its OWN direction
 * (inherit / TB / LR / BT / RL) while the outer layout treats the Frame as one block.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateElkLayoutSync } from '../../src/engine/index.ts';
import type { NeuroEdge, NeuroNode } from '../../src/types/index.ts';

const shape = (id: string, parentId?: string): NeuroNode => ({
  id, type: 'shape', position: { x: 0, y: 0 }, width: 100, height: 40, parentId, data: { label: id },
});
const frame = (id: string, direction?: string, parentId?: string): NeuroNode => ({
  id, type: 'frame', position: { x: 0, y: 0 }, width: 300, height: 200, parentId,
  data: { label: id, title: id, ...(direction ? { direction: direction as never } : {}) },
});
const pos = (nodes: NeuroNode[], id: string) => nodes.find((n) => n.id === id)!.position;

const chainInFrame = (dir?: string, globalDir = 'TB') => {
  const nodes = [frame('F', dir), shape('a', 'F'), shape('b', 'F'), shape('c', 'F')];
  const edges: NeuroEdge[] = [
    { id: 'e1', source: 'a', target: 'b' },
    { id: 'e2', source: 'b', target: 'c' },
  ];
  return calculateElkLayoutSync(nodes, edges, { direction: globalDir }).nodes;
};

describe('#95 Frame own layout direction', () => {
  it('LR Frame inside a TB diagram arranges children left to right', () => {
    const n = chainInFrame('LR');
    assert.ok(pos(n, 'a').x < pos(n, 'b').x && pos(n, 'b').x < pos(n, 'c').x);
    assert.equal(pos(n, 'a').y, pos(n, 'b').y);
  });
  it('TB Frame inside an LR diagram arranges children top to bottom', () => {
    const n = chainInFrame('TB', 'LR');
    assert.ok(pos(n, 'a').y < pos(n, 'b').y && pos(n, 'b').y < pos(n, 'c').y);
    assert.equal(pos(n, 'a').x, pos(n, 'b').x);
  });
  it('BT and RL Frames reverse the flow', () => {
    const bt = chainInFrame('BT');
    assert.ok(pos(bt, 'a').y > pos(bt, 'b').y && pos(bt, 'b').y > pos(bt, 'c').y);
    const rl = chainInFrame('RL');
    assert.ok(pos(rl, 'a').x > pos(rl, 'b').x && pos(rl, 'b').x > pos(rl, 'c').x);
  });
  it('without a direction (inherit) children follow the diagram direction (LR diagram -> left to right)', () => {
    const n = chainInFrame(undefined, 'LR');
    assert.ok(pos(n, 'a').x < pos(n, 'b').x && pos(n, 'b').x < pos(n, 'c').x);
  });
  it('sibling Frames each use their own direction; the Frame grows to fit and the outer layout treats it as one block', () => {
    const nodes = [
      frame('F1', 'LR'), shape('a', 'F1'), shape('b', 'F1'), shape('c', 'F1'),
      frame('F2', 'TB'), shape('d', 'F2'), shape('e', 'F2'), shape('f', 'F2'),
    ];
    const edges: NeuroEdge[] = [
      { id: 'e1', source: 'a', target: 'b' }, { id: 'e2', source: 'b', target: 'c' },
      { id: 'e3', source: 'd', target: 'e' }, { id: 'e4', source: 'e', target: 'f' },
      { id: 'e5', source: 'c', target: 'd' }, // cross-Frame connector
    ];
    const n = calculateElkLayoutSync(nodes, edges, { direction: 'TB' }).nodes;
    assert.ok(pos(n, 'a').x < pos(n, 'c').x, 'F1 is horizontal');
    assert.ok(pos(n, 'd').y < pos(n, 'f').y, 'F2 is vertical');
    const f1 = n.find((x) => x.id === 'F1')!;
    const f2 = n.find((x) => x.id === 'F2')!;
    assert.ok(f1.width! >= pos(n, 'c').x + 100, 'F1 wide enough for its row');
    assert.ok(f2.height! >= pos(n, 'f').y + 40, 'F2 tall enough for its column');
    assert.ok(f1.position.y + f1.height! <= f2.position.y, 'outer TB layout stacks the two blocks without overlap');
  });
  it('nested Frame direction is independent of its parent Frame', () => {
    const nodes = [frame('P', 'LR'), frame('C', 'TB', 'P'), shape('x', 'C'), shape('y', 'C')];
    const edges: NeuroEdge[] = [{ id: 'e1', source: 'x', target: 'y' }];
    const n = calculateElkLayoutSync(nodes, edges, { direction: 'LR' }).nodes;
    assert.ok(pos(n, 'x').y < pos(n, 'y').y);
  });
});
