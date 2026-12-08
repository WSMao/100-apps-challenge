/**
 * #115 Page Auto Layout: persistent Page layout settings (parity with DiagramDocument), Continuous
 * relayout in the same transaction as the triggering edit, MindMap -> Page paste deferral, legacy loads.
 * Everything goes through the real store (public actions + undo); no internal collaborator is mocked.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { resolvePageLayoutSettings } from '../src/engine/index.ts';
import * as exportUtils from '../src/utils/exportUtils.ts';
import {
  NODE_CLIPBOARD_KIND,
  NODE_CLIPBOARD_VERSION,
  type NodeClipboardPayload,
} from '../src/utils/nodeClipboard.ts';
import type { NeuroEdge, NeuroNode } from '../src/types/index.ts';

const s = () => useProjectStore.getState();
const pg = () => s().pages[s().activePageId];

/** A fresh empty Page with two connected shapes (a -> b) laid out nowhere in particular. */
function chainPage() {
  const pageId = s().addPage('Layout #115');
  s().setActivePage(pageId);
  const a = s().addNode({ type: 'shape', position: { x: 400, y: 400 }, data: { label: 'A' } });
  const b = s().addNode({ type: 'shape', position: { x: 50, y: 700 }, data: { label: 'B' } });
  s().addEdge({ source: a, target: b });
  return { pageId, a, b };
}
const pos = (id: string) => s().nodes[id].position;

beforeEach(() => {
  s().resetToSeed();
  useProjectStore.temporal.getState().clear();
});

describe('Page layout settings: defaults, persistence, legacy', () => {
  it('a Page without any layout field resolves to the Diagram-equivalent defaults', () => {
    expect(resolvePageLayoutSettings({})).toEqual({
      layoutDirection: 'TB',
      continuousLayout: false,
      floatingLayout: 'leave',
      connectorRouting: 'smoothstep',
      layoutSpacing: 'normal',
      lineJump: true,
    });
  });

  it('coerces garbage values from hand-edited / legacy JSON back to defaults', () => {
    const settings = resolvePageLayoutSettings({
      layoutDirection: 'sideways',
      continuousLayout: 'yes',
      floatingLayout: 'x',
      connectorRouting: 'zigzag',
      layoutSpacing: 'huge',
      lineJump: 3,
    } as never);
    expect(settings).toEqual({
      layoutDirection: 'TB',
      continuousLayout: false,
      floatingLayout: 'leave',
      connectorRouting: 'smoothstep',
      layoutSpacing: 'normal',
      lineJump: true,
    });
  });

  it('persists every setting on the Page and survives a JSON export -> import round trip', () => {
    const { pageId } = chainPage();
    s().setPageLayoutDirection('LR', pageId);
    s().setPageContinuousLayout(true, pageId);
    s().setPageFloatingLayout('gather', pageId);
    s().setPageConnectorRouting('bezier', pageId);
    s().setPageLayoutSpacing('spacious', pageId);
    s().setPageLineJump(false, pageId);

    const parsed = exportUtils.importProjectFromJson(exportUtils.exportProjectAsJson(s() as never));
    expect(resolvePageLayoutSettings(parsed.pages[pageId])).toEqual({
      layoutDirection: 'LR',
      continuousLayout: true,
      floatingLayout: 'gather',
      connectorRouting: 'bezier',
      layoutSpacing: 'spacious',
      lineJump: false,
    });
  });

  it('a legacy exported project (no layout fields) imports and resolves to defaults', () => {
    const json = JSON.parse(exportUtils.exportProjectAsJson(s() as never));
    for (const p of Object.values(json.pages ?? {}) as Array<Record<string, unknown>>) {
      for (const k of ['layoutDirection', 'continuousLayout', 'floatingLayout', 'connectorRouting', 'layoutSpacing']) delete p[k];
    }
    const parsed = exportUtils.importProjectFromJson(JSON.stringify(json));
    const first = Object.values(parsed.pages)[0];
    expect(resolvePageLayoutSettings(first).continuousLayout).toBe(false);
    expect(resolvePageLayoutSettings(first).layoutDirection).toBe('TB');
  });
});

describe('Page Auto Layout honors the persisted settings', () => {
  it('direction: TB stacks vertically, LR flows horizontally', () => {
    const { pageId, a, b } = chainPage();
    s().setPageLayoutDirection('TB', pageId);
    s().autoLayoutPage();
    expect(pos(b).y).toBeGreaterThan(pos(a).y);
    s().setPageLayoutDirection('LR', pageId);
    s().autoLayoutPage();
    expect(pos(b).x).toBeGreaterThan(pos(a).x);
    expect(pos(b).y).toBe(pos(a).y);
  });

  it('spacing: spacious leaves a larger gap than compact', () => {
    const { pageId, a, b } = chainPage();
    s().setPageLayoutSpacing('compact', pageId);
    s().autoLayoutPage();
    const compactGap = pos(b).y - pos(a).y;
    s().setPageLayoutSpacing('spacious', pageId);
    s().autoLayoutPage();
    expect(pos(b).y - pos(a).y).toBeGreaterThan(compactGap);
  });

  it('connector routing: switching overwrites the Page edges and new connectors adopt it', () => {
    const { pageId, b } = chainPage();
    s().setPageConnectorRouting('straight', pageId);
    const edgeId = pg().edgeIds[0];
    expect(s().edges[edgeId].type).toBe('straight');
    expect(s().edges[edgeId].data?.routingType).toBe('straight');
    const c = s().addNode({ type: 'shape', position: { x: 10, y: 10 }, data: { label: 'C' } });
    const e2 = s().addEdge({ source: b, target: c });
    expect(s().edges[e2].type).toBe('straight');
  });

  it('floating: leave keeps unconnected objects in place, gather collects them', () => {
    const { pageId } = chainPage();
    const f1 = s().addNode({ type: 'shape', position: { x: 900, y: 900 }, data: { label: 'F1' } });
    const f2 = s().addNode({ type: 'shape', position: { x: 1500, y: 100 }, data: { label: 'F2' } });
    s().autoLayoutPage();
    expect(pos(f1)).toEqual({ x: 900, y: 900 });
    expect(pos(f2)).toEqual({ x: 1500, y: 100 });
    s().setPageFloatingLayout('gather', pageId);
    s().autoLayoutPage();
    expect(pos(f1)).not.toEqual({ x: 900, y: 900 });
  });

  it('one Auto Layout press is exactly one Undo step', () => {
    const { a } = chainPage();
    const before = { ...pos(a) };
    s().autoLayoutPage();
    expect(pos(a)).not.toEqual(before);
    s().undo();
    expect(pos(a)).toEqual(before);
  });
});

describe('Continuous: relayout in the same transaction as the edit', () => {
  it('enabling Continuous lays out immediately; disabling leaves positions alone', () => {
    const { pageId, a, b } = chainPage();
    s().setPageContinuousLayout(true, pageId);
    expect(pos(b).y).toBeGreaterThan(pos(a).y);
    const keep = { ...pos(b) };
    s().setPageContinuousLayout(false, pageId);
    expect(pos(b)).toEqual(keep);
  });

  it('with Continuous OFF an edit does not relayout', () => {
    const { b } = chainPage();
    const keep = { ...pos(b) };
    const c = s().addNode({ type: 'shape', position: { x: 5, y: 5 }, data: { label: 'C' } });
    s().addEdge({ source: b, target: c });
    expect(pos(b)).toEqual(keep);
    expect(pos(c)).toEqual({ x: 5, y: 5 });
  });

  it('connecting a new node relays out in ONE undo step', () => {
    const { pageId, b } = chainPage();
    s().setPageContinuousLayout(true, pageId);
    const c = s().addNode({ type: 'shape', position: { x: 5, y: 5 }, data: { label: 'C' } });
    const before = { ...pos(b) };
    const beforeC = { ...pos(c) };
    const edgeId = s().addEdge({ source: b, target: c });
    expect(pos(c).y).toBeGreaterThan(pos(b).y);
    s().undo();
    expect(s().edges[edgeId]).toBeUndefined();
    expect(pos(b)).toEqual(before);
    expect(pos(c)).toEqual(beforeC);
  });

  it('addConnectedNode relays out and one undo removes both node and layout', () => {
    const { pageId, b } = chainPage();
    s().setPageContinuousLayout(true, pageId);
    const nodeCount = pg().nodeIds.length;
    const { nodeId } = s().addConnectedNode(
      { type: 'shape', position: { x: 3, y: 3 }, data: { label: 'N' } },
      { source: b, target: '' }
    );
    expect(pos(nodeId).y).toBeGreaterThan(pos(b).y);
    s().undo();
    expect(pg().nodeIds.length).toBe(nodeCount);
  });

  it('deleting a node relays out the rest; one undo restores node and positions', () => {
    const { pageId, a, b } = chainPage();
    const c = s().addNode({ type: 'shape', position: { x: 5, y: 5 }, data: { label: 'C' } });
    s().addEdge({ source: b, target: c });
    s().setPageContinuousLayout(true, pageId);
    const before = { a: { ...pos(a) }, c: { ...pos(c) } };
    s().deleteNodes([b]);
    expect(s().nodes[b]).toBeUndefined();
    s().undo();
    expect(s().nodes[b]).toBeDefined();
    expect(pos(a)).toEqual(before.a);
    expect(pos(c)).toEqual(before.c);
  });

  it('deleting a connector under Continuous is one undo step that restores it', () => {
    const { pageId } = chainPage();
    s().setPageContinuousLayout(true, pageId);
    const edgeId = pg().edgeIds[0];
    s().deleteEdges([edgeId]);
    expect(s().edges[edgeId]).toBeUndefined();
    s().undo();
    expect(s().edges[edgeId]).toBeDefined();
  });

  it('the React Flow Delete-key path (onNodesChange remove) relays out in one undo step', () => {
    const { pageId, a, b } = chainPage();
    const c = s().addNode({ type: 'shape', position: { x: 5, y: 5 }, data: { label: 'C' } });
    s().addEdge({ source: b, target: c });
    s().setPageContinuousLayout(true, pageId);
    const before = { a: { ...pos(a) }, c: { ...pos(c) } };
    s().onNodesChange([{ id: b, type: 'remove' }]);
    expect(s().nodes[b]).toBeUndefined();
    s().undo();
    expect(s().nodes[b]).toBeDefined();
    expect(pos(a)).toEqual(before.a);
    expect(pos(c)).toEqual(before.c);
  });

  it('onEdgesChange remove and onConnect are Continuous-aware too', () => {
    const { pageId, b } = chainPage();
    s().setPageContinuousLayout(true, pageId);
    const c = s().addNode({ type: 'shape', position: { x: 5, y: 5 }, data: { label: 'C' } });
    s().onConnect({ source: b, target: c, sourceHandle: null, targetHandle: null });
    expect(pos(c).y).toBeGreaterThan(pos(b).y);
    const edgeId = pg().edgeIds[pg().edgeIds.length - 1];
    s().onEdgesChange([{ id: edgeId, type: 'remove' }]);
    expect(s().edges[edgeId]).toBeUndefined();
  });

  it('changing Connector routing under Continuous keeps the layout and the routing', () => {
    const { pageId, a, b } = chainPage();
    s().setPageContinuousLayout(true, pageId);
    s().setPageConnectorRouting('bezier', pageId);
    expect(pos(b).y).toBeGreaterThan(pos(a).y);
    expect(s().edges[pg().edgeIds[0]].type).toBe('bezier');
  });

  it('direction change under Continuous relayouts immediately', () => {
    const { pageId, a, b } = chainPage();
    s().setPageContinuousLayout(true, pageId);
    s().setPageLayoutDirection('LR', pageId);
    expect(pos(b).x).toBeGreaterThan(pos(a).x);
  });
});

describe('MindMap -> Page paste (#99 decision)', () => {
  const shape = (id: string, x: number, y: number): NeuroNode =>
    ({ id, type: 'shape', position: { x, y }, width: 120, height: 40, data: { label: id } }) as NeuroNode;
  /** A left-to-right MindMap: root, then two children to its right. */
  function mindMapClip(): NodeClipboardPayload {
    const branch = (id: string, source: string, target: string): NeuroEdge =>
      ({ id, source, target, type: 'bezier', data: { edgeKind: 'branch', routingType: 'bezier' } }) as NeuroEdge;
    return {
      kind: NODE_CLIPBOARD_KIND,
      version: NODE_CLIPBOARD_VERSION,
      origin: 'mindmap',
      nodes: [shape('r', 0, 100), shape('c1', 300, 0), shape('c2', 300, 200)],
      edges: [branch('e1', 'r', 'c1'), branch('e2', 'r', 'c2')],
      defaultLayout: 'left-to-right',
      copiedAt: 1,
    };
  }
  function pasteInto(pageId: string) {
    s().setActivePage(pageId);
    const outcome = s().pasteNodeClip({ kind: 'page' }, mindMapClip(), { x: 500, y: 500 });
    const ids = pg().nodeIds.map((id) => s().nodes[id]);
    const byLabel = (l: string) => ids.find((n) => n.data.label === l)!;
    return { outcome, r: byLabel('r'), c1: byLabel('c1'), c2: byLabel('c2') };
  }

  it('Continuous OFF: replicates the MindMap layout (children to the right)', () => {
    const pageId = s().addPage('MM off');
    const { r, c1, c2 } = pasteInto(pageId);
    expect(c1.position.x).toBeGreaterThan(r.position.x + 100);
    expect(c1.position.y).toBeLessThan(c2.position.y);
  });

  it('Continuous ON with TB: the Page decides (children below the root), one Undo removes it all', () => {
    const pageId = s().addPage('MM on');
    s().setPageContinuousLayout(true, pageId);
    s().setPageLayoutDirection('TB', pageId);
    useProjectStore.temporal.getState().clear();
    const { r, c1, c2 } = pasteInto(pageId);
    expect(c1.position.y).toBeGreaterThan(r.position.y);
    expect(c2.position.y).toBeGreaterThan(r.position.y);
    expect(c1.position.x).not.toBe(c2.position.x);
    s().undo();
    expect(pg().nodeIds).toHaveLength(0);
  });
});
