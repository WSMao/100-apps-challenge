/**
 * Ticket #89 round 3, item 4: multi-select bounding outline and Logical Group outline / style
 * inside a Diagram, same as the Page (hover preview, click selects the group, double-click enters
 * in-group editing, Esc leaves it, group border / background style in the Floating Action Bar).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('react/jsx-dev-runtime', async (importOriginal) =>
  (await import('./helpers/gestureHarness.ts')).wrapJsxDevRuntime(await importOriginal<any>())
);
vi.mock('react/jsx-runtime', async (importOriginal) =>
  (await import('./helpers/gestureHarness.ts')).wrapJsxRuntime(await importOriginal<any>())
);

import React from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { computeSelectionBounds as engineBounds, createStandaloneDiagramPayload } from '../src/engine/index.ts';
import { computeSelectionBounds as pageBounds } from '../src/components/canvas/Canvas.tsx';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import { buildDiagramNodeBarScope } from '../src/components/diagram/diagramBarScopes.ts';
import { DiagramContainerBox } from '../src/components/diagram/DiagramViewportCanvas.tsx';
import { installFakeWindow, mouseEvent, recorded, render } from './helpers/gestureHarness.ts';

const store = () => useProjectStore.getState();
const press = (key: string, mods: { meta?: boolean } = {}) =>
  handleGlobalKeyDown({ key, metaKey: mods.meta, target: null, preventDefault: () => {} });
let win: ReturnType<typeof installFakeWindow> | null = null;
afterEach(() => {
  win?.uninstall();
  win = null;
});
beforeEach(() => {
  useProjectStore.getState().resetToSeed();
  useProjectStore.temporal.getState().clear();
});

function seed() {
  const s = store();
  const d = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
  const mk = (x: number, y: number) =>
    s.addDiagramInnerNode(d, { type: 'shape', position: { x, y }, width: 100, height: 50 }) as string;
  const a = mk(100, 100);
  const b = mk(300, 200);
  const c = mk(600, 400);
  s.setDiagramViewport(d, { x: 0, y: 0, zoom: 1 });
  s.setDiagramMode(d, 'editing');
  select(d, []);
  return { d, a, b, c };
}

function select(d: string, ids: string[], extra: Record<string, unknown> = {}) {
  store().setActiveDiagramSelection({
    diagramPath: [d],
    nodeIds: ids,
    edgeIds: [],
    editingItemId: null,
    editingInitialValue: null,
    ...extra,
  });
}

function markup(d: string): string {
  return render(
    React.createElement(
      ReactFlowProvider,
      null,
      React.createElement(DiagramContainerBox, {
        node: store().nodes[d],
        isOuterSelected: false,
        isDark: false,
        onResizeMouseDown: () => {},
      })
    )
  );
}

const docOf = (d: string) => store().nodes[d].data.diagram!;

describe('Multi-select bounding outline in a Diagram (#89 item 4)', () => {
  it('the shared bounds function matches the Page result for the same objects', () => {
    const { d, a, b } = seed();
    const nodes = docOf(d).nodes;
    expect(engineBounds(nodes, [a, b])).toEqual(pageBounds(nodes, [a, b]));
    expect(engineBounds(nodes, [a, b])).toMatchObject({ x: 88, y: 88, width: 324, height: 174, count: 2, isGroup: false });
  });

  it('two selected objects show one bounding outline around both, a single selection does not', () => {
    const { d, a, b } = seed();
    select(d, [a, b]);
    const html = markup(d);
    expect(html).toContain('data-testid="diagram-selection-bounding-box"');
    expect(html).toContain('data-is-group="false"');
    select(d, [a]);
    expect(markup(d)).not.toContain('data-testid="diagram-selection-bounding-box"');
  });

  it('the outline does not intercept pointer events', () => {
    const { d, a, b } = seed();
    select(d, [a, b]);
    markup(d);
    const box = recorded.get('diagram-selection-bounding-box');
    expect(box!.props.className).toContain('pointer-events-none');
  });
});

describe('Logical Group in a Diagram (#89 item 4)', () => {
  it('Cmd+G groups the selection and Cmd+G again ungroups it', () => {
    const { d, a, b } = seed();
    select(d, [a, b]);
    press('g', { meta: true });
    const gid = docOf(d).nodes.find((n) => n.id === a)!.groupId;
    expect(gid).toBeTruthy();
    expect(docOf(d).nodes.find((n) => n.id === b)!.groupId).toBe(gid);
    press('g', { meta: true });
    expect(docOf(d).nodes.find((n) => n.id === a)!.groupId).toBeUndefined();
  });

  it('a grouped selection shows the group outline (data-is-group)', () => {
    const { d, a, b } = seed();
    select(d, [a, b]);
    press('g', { meta: true });
    select(d, [a, b]);
    expect(markup(d)).toContain('data-is-group="true"');
  });

  it('hovering a member previews the group outline through the real mouse handler', () => {
    const { d, a, b } = seed();
    select(d, [a, b]);
    press('g', { meta: true });
    select(d, []);
    markup(d);
    expect(recorded.get('diagram-group-hover-preview')).toBeUndefined();
    recorded.get(`diagram-inner-node-${a}`)!.props.onMouseEnter(mouseEvent(0, 0));
    expect(markup(d)).toContain('data-testid="diagram-group-hover-preview"');
    recorded.get(`diagram-inner-node-${a}`)!.props.onMouseLeave(mouseEvent(0, 0));
    expect(markup(d)).not.toContain('data-testid="diagram-group-hover-preview"');
  });

  it('a single click on a member selects the whole group', () => {
    const { d, a, b, c } = seed();
    select(d, [a, b]);
    press('g', { meta: true });
    select(d, []);
    markup(d);
    win = installFakeWindow();
    recorded.get(`diagram-inner-node-${a}`)!.props.onMouseDown(mouseEvent(110, 110));
    win.fake.dispatch('mouseup', mouseEvent(110, 110));
    expect([...store().activeDiagramSelection!.nodeIds].sort()).toEqual([a, b].sort());
    expect(store().activeDiagramSelection!.nodeIds).not.toContain(c);
  });

  it('double-click on a member enters in-group editing: clicks then select a single member and the outline stays', () => {
    const { d, a, b } = seed();
    select(d, [a, b]);
    press('g', { meta: true });
    const gid = docOf(d).nodes.find((n) => n.id === a)!.groupId!;
    markup(d);
    recorded.get(`diagram-inner-node-${a}`)!.props.onDoubleClick(mouseEvent(110, 110));
    expect(store().activeDiagramSelection!.editingGroupId).toBe(gid);
    markup(d);
    win = installFakeWindow();
    recorded.get(`diagram-inner-node-${b}`)!.props.onMouseDown(mouseEvent(310, 210));
    win.fake.dispatch('mouseup', mouseEvent(310, 210));
    expect(store().activeDiagramSelection!.nodeIds).toEqual([b]);
    expect(store().activeDiagramSelection!.editingGroupId).toBe(gid);
    win.uninstall();
    win = null;
    expect(markup(d)).toContain('data-testid="diagram-editing-group-bounding-box"');
  });

  it('Esc leaves in-group editing first (the selection stays), clicking elsewhere also leaves it', () => {
    const { d, a, b, c } = seed();
    select(d, [a, b]);
    press('g', { meta: true });
    const gid = docOf(d).nodes.find((n) => n.id === a)!.groupId!;
    select(d, [a], { editingGroupId: gid });
    press('Escape');
    expect(store().activeDiagramSelection!.editingGroupId).toBeFalsy();
    expect(store().activeDiagramSelection!.nodeIds).toEqual([a]);

    select(d, [a], { editingGroupId: gid });
    markup(d);
    win = installFakeWindow();
    recorded.get(`diagram-inner-node-${c}`)!.props.onMouseDown(mouseEvent(610, 410));
    win.fake.dispatch('mouseup', mouseEvent(610, 410));
    expect(store().activeDiagramSelection!.editingGroupId).toBeFalsy();
  });
});

describe('Logical Group style in a Diagram (#89 item 4)', () => {
  function grouped() {
    const { d, a, b, c } = seed();
    select(d, [a, b]);
    press('g', { meta: true });
    const gid = docOf(d).nodes.find((n) => n.id === a)!.groupId!;
    return { d, a, b, c, gid };
  }

  it('setDiagramGroupStyle stores the style in the Diagram document only and null resets it', () => {
    const { d, gid } = grouped();
    store().setDiagramGroupStyle(d, gid, { backgroundColor: '#3b82f626', borderColor: '#3b82f6', borderWidth: 2 });
    expect(docOf(d).groupStyles?.[gid]).toMatchObject({ borderColor: '#3b82f6' });
    expect(store().pages[store().activePageId].groupStyles?.[gid]).toBeUndefined();
    store().setDiagramGroupStyle(d, gid, null);
    expect(docOf(d).groupStyles?.[gid]).toBeUndefined();
  });

  it('a styled group renders a background / border box behind its members', () => {
    const { d, gid } = grouped();
    store().setDiagramGroupStyle(d, gid, { backgroundColor: '#3b82f626', borderColor: '#3b82f6' });
    const html = markup(d);
    expect(html).toContain(`data-testid="diagram-logical-group-box-${gid}"`);
    expect(html).toContain('background-color:#3b82f626');
  });

  it('an unstyled group draws no group box', () => {
    const { d, gid } = grouped();
    expect(markup(d)).not.toContain(`diagram-logical-group-box-${gid}`);
  });

  it('the Floating Action Bar scope supports group style for a Diagram and the bar shows the control', () => {
    const { d, a, b, gid } = grouped();
    const scope = buildDiagramNodeBarScope([d], docOf(d), [a, b], 1);
    expect(scope.supportsGroupStyle).toBe(true);
    scope.setGroupStyle!(gid, { borderColor: '#ef4444' });
    expect(docOf(d).groupStyles?.[gid]?.borderColor).toBe('#ef4444');
    select(d, [a, b]);
    expect(markup(d)).toContain('data-testid="action-group-style"');
  });
});
