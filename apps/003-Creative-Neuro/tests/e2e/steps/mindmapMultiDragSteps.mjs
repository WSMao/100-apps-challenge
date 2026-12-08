/**
 * Real-Chrome CDP E2E (#110): nodes selected together in a MindMap move together on drag.
 * Real CDP mouse / keyboard input only (rules.md 9.1: no JS .click() / dispatchEvent).
 *
 * Semantics under test (see docs/PRD.md MindMap story 22):
 *   - Auto Layout OFF: every selected, unlocked node moves, each with its subtree.
 *   - Auto Layout ON : a short drag moves only Floating / root nodes (with their subtrees); a selected Branch
 *     node stays where Auto Layout puts it. Structural drops (re-parent / re-order / detach) are Step 58.
 *   - One drag = one Undo step. A plain click (no movement) on one of several selected nodes narrows to it.
 */
import { sleep, evalExpr, pressModKey } from './cdpHelpers.mjs';
import { assert } from './diagramFrameParitySteps.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';
export const SHIFT = 8;
export const CMD = 4;

export const mouse = (pageSend, type, x, y, modifiers = 0) =>
  pageSend('Input.dispatchMouseEvent', { type, x: Math.round(x), y: Math.round(y), button: 'left', buttons: 1, modifiers, clickCount: 1 });

export async function clickMod(pageSend, x, y, modifiers = 0) {
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(x), y: Math.round(y), button: 'none', buttons: 0, modifiers });
  await mouse(pageSend, 'mousePressed', x, y, modifiers);
  await sleep(30);
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'left', buttons: 0, modifiers, clickCount: 1 });
  await sleep(120);
}

export async function dragMod(pageSend, sx, sy, ex, ey, modifiers = 0, steps = 10) {
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(sx), y: Math.round(sy), button: 'none', buttons: 0, modifiers });
  await mouse(pageSend, 'mousePressed', sx, sy, modifiers);
  await sleep(40);
  for (let i = 1; i <= steps; i++) {
    await mouse(pageSend, 'mouseMoved', sx + ((ex - sx) * i) / steps, sy + ((ey - sy) * i) / steps, modifiers);
    await sleep(20);
  }
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(ex), y: Math.round(ey), button: 'left', buttons: 0, modifiers, clickCount: 1 });
  await sleep(250);
}

const rect = (pageSend, selector) =>
  evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
  );
/** Screen px per world px of the MindMap (the viewport zoom differs between the standalone and the full E2E run). */
export const worldScale = (pageSend, id) =>
  evalExpr(
    pageSend,
    `(() => { const el = document.querySelector("[data-testid='mindmap-inner-node-${id}']"); if (!el) return 1;
      const w = parseFloat(el.style.width) || 156; return el.getBoundingClientRect().width / w; })()`
  );
export const nodeRect = (pageSend, id) => rect(pageSend, `[data-testid='mindmap-inner-node-${id}']`);

async function seed(pageSend, { autoLayout }) {
  const ids = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed(); s.setThemeMode('light');
      const pid = s.addPage('MindMap multi drag'); s.setActivePage(pid);
      await sleep(250);
      const mmId = ${STORE}.getState().addNode({ type: 'mindmap', position: { x: 60, y: 60 }, width: 1000, height: 640, data: { label: 'MM', title: 'MM' } });
      ${STORE}.getState().setMindMapMode([mmId], 'editing');
      const rootId = ${STORE}.getState().nodes[mmId].data.mindmap.mainRootId;
      const c1 = ${STORE}.getState().addMindMapChild([mmId], rootId, 'Child 1');
      const g1 = ${STORE}.getState().addMindMapChild([mmId], c1, 'Grand 1');
      const c2 = ${STORE}.getState().addMindMapChild([mmId], rootId, 'Child 2');
      const f1 = ${STORE}.getState().addMindMapInnerNode([mmId], { type: 'shape', position: { x: 60, y: 300 }, label: 'Float 1', isFloating: true, isMindMapRoot: true, isMainRoot: false });
      const fk = ${STORE}.getState().addMindMapChild([mmId], f1, 'Float kid');
      const f2 = ${STORE}.getState().addMindMapInnerNode([mmId], { type: 'shape', position: { x: 420, y: 360 }, label: 'Float 2', isFloating: true, isMindMapRoot: true, isMainRoot: false });
      ${STORE}.getState().setMindMapAutoLayout([mmId], ${autoLayout});
      ${STORE}.getState().setSelectedNodes([]);
      ${STORE}.getState().setActiveMindMapSelection(null);
      await sleep(500);
      return { mmId, rootId, c1, g1, c2, f1, fk, f2 };
    })()`
  );
  assert(ids?.mmId && ids.f2, 'Failed to seed the MindMap fixture', ids);
  return ids;
}

export const pos = (pageSend, mmId) =>
  evalExpr(
    pageSend,
    `(() => { const d = ${STORE}.getState().nodes[${JSON.stringify(mmId)}].data.mindmap;
      const o = {}; for (const n of d.nodes) o[n.id] = { x: n.position.x, y: n.position.y };
      return { pos: o, edges: d.edges.map((e) => e.source + '>' + e.target + ':' + (e.data?.edgeKind ?? 'branch')).sort(),
        floating: d.nodes.filter((n) => n.data.isFloating).map((n) => n.id).sort() }; })()`
  );
export const selection = (pageSend) =>
  evalExpr(pageSend, `(${STORE}.getState().activeMindMapSelection?.nodeIds ?? []).slice().sort()`);

const delta = (a, b, id) => ({ dx: b.pos[id].x - a.pos[id].x, dy: b.pos[id].y - a.pos[id].y });
const moved = (a, b, id) => delta(a, b, id).dx !== 0 || delta(a, b, id).dy !== 0;
const same = (d1, d2) => d1.dx === d2.dx && d1.dy === d2.dy;
export const sorted = (...a) => a.slice().sort();

export async function undo(pageSend) {
  await pressModKey(pageSend, 'z', 90);
  await sleep(300);
}

export async function runStep56MindMapMultiDrag(pageSend) {
  console.log('\n[E2E Step 56] MindMap: multi-select then drag moves the selection together (Auto Layout ON / OFF, one Undo step) (#110)...');

  // ===================== Auto Layout OFF: Shift-click two Branch nodes, drag one =====================
  let ids = await seed(pageSend, { autoLayout: false });
  let r1 = await nodeRect(pageSend, ids.c1);
  let r2 = await nodeRect(pageSend, ids.c2);
  assert(r1 && r2, 'Child nodes render in the MindMap', { r1, r2 });
  await clickMod(pageSend, r1.x, r1.y);
  await clickMod(pageSend, r2.x, r2.y, SHIFT);
  assert((await selection(pageSend)).join() === sorted(ids.c1, ids.c2).join(), 'Shift-click multi-selects two nodes', await selection(pageSend));

  let before = await pos(pageSend, ids.mmId);
  r1 = await nodeRect(pageSend, ids.c1);
  const S1 = await worldScale(pageSend, ids.c1);
  await dragMod(pageSend, r1.x, r1.y, r1.x + 60 * S1, r1.y + 45 * S1);
  let after = await pos(pageSend, ids.mmId);
  const d1 = delta(before, after, ids.c1);
  assert(d1.dx > 10 && d1.dy > 10, 'OFF: the dragged node moved', d1);
  assert(same(d1, delta(before, after, ids.c2)), 'OFF: the other selected node moved by the same delta', { d1, c2: delta(before, after, ids.c2) });
  assert(same(d1, delta(before, after, ids.g1)), "OFF: the dragged node's subtree moved with it", { d1, g1: delta(before, after, ids.g1) });
  assert(!moved(before, after, ids.rootId) && !moved(before, after, ids.f1) && !moved(before, after, ids.f2), 'OFF: unselected nodes stay', after.pos);
  assert(after.edges.join() === before.edges.join(), 'OFF: a group drag never re-parents (edges unchanged)', after.edges);
  assert((await selection(pageSend)).join() === sorted(ids.c1, ids.c2).join(), 'OFF: the multi-selection survives the drag', await selection(pageSend));
  await undo(pageSend);
  let undone = await pos(pageSend, ids.mmId);
  assert(JSON.stringify(undone.pos) === JSON.stringify(before.pos), 'OFF: ONE Undo restores every node of the group drag', undone.pos);

  // ===================== Auto Layout OFF: marquee select, then drag =====================
  ids = await seed(pageSend, { autoLayout: false });
  r1 = await nodeRect(pageSend, ids.c1);
  r2 = await nodeRect(pageSend, ids.c2);
  const boxL = Math.min(r1.left, r2.left) - 14;
  const boxT = Math.min(r1.top, r2.top) - 14;
  const boxR = Math.max(r1.right, r2.right) + 14;
  const boxB = Math.max(r1.bottom, r2.bottom) + 14;
  await dragMod(pageSend, boxR, boxB, boxL, boxT);
  const marquee = await selection(pageSend);
  assert(marquee.includes(ids.c1) && marquee.includes(ids.c2) && marquee.length >= 2, 'A real marquee drag multi-selects the intersected nodes', marquee);
  before = await pos(pageSend, ids.mmId);
  r2 = await nodeRect(pageSend, ids.c2);
  const S2 = await worldScale(pageSend, ids.c2);
  await dragMod(pageSend, r2.x, r2.y, r2.x - 30 * S2, r2.y + 40 * S2);
  after = await pos(pageSend, ids.mmId);
  const dm = delta(before, after, ids.c2);
  assert(dm.dy > 10, 'Marquee selection: the dragged node moved', dm);
  for (const id of marquee) {
    assert(same(dm, delta(before, after, id)), `Marquee selection: ${id} moved by the same delta`, { dm, d: delta(before, after, id) });
  }
  await undo(pageSend);
  undone = await pos(pageSend, ids.mmId);
  assert(JSON.stringify(undone.pos) === JSON.stringify(before.pos), 'Marquee drag: ONE Undo restores the whole group', undone.pos);

  // ===================== ⌘-click multi-select =====================
  r1 = await nodeRect(pageSend, ids.c1);
  r2 = await nodeRect(pageSend, ids.c2);
  await clickMod(pageSend, r1.x, r1.y);
  await clickMod(pageSend, r2.x, r2.y, CMD);
  assert((await selection(pageSend)).join() === sorted(ids.c1, ids.c2).join(), '⌘-click adds a node to the selection', await selection(pageSend));

  // plain click (no movement) on one selected node narrows the selection to it
  await clickMod(pageSend, r1.x, r1.y);
  assert((await selection(pageSend)).join() === ids.c1, 'A plain click on one of several selected nodes narrows the selection to it', await selection(pageSend));

  // ===================== Auto Layout ON: Floating nodes move together =====================
  ids = await seed(pageSend, { autoLayout: true });
  let f1 = await nodeRect(pageSend, ids.f1);
  let f2 = await nodeRect(pageSend, ids.f2);
  await clickMod(pageSend, f1.x, f1.y);
  await clickMod(pageSend, f2.x, f2.y, SHIFT);
  assert((await selection(pageSend)).join() === sorted(ids.f1, ids.f2).join(), 'ON: Shift-click multi-selects two Floating nodes', await selection(pageSend));
  before = await pos(pageSend, ids.mmId);
  f2 = await nodeRect(pageSend, ids.f2);
  const S3 = await worldScale(pageSend, ids.f2);
  await dragMod(pageSend, f2.x, f2.y, f2.x + 60 * S3, f2.y - 45 * S3);
  after = await pos(pageSend, ids.mmId);
  const df = delta(before, after, ids.f2);
  assert(df.dx > 10 && df.dy < -10, 'ON: the dragged Floating node moved', df);
  assert(same(df, delta(before, after, ids.f1)), 'ON: the other selected Floating node moved by the same delta', { df, f1: delta(before, after, ids.f1) });
  assert(same(df, delta(before, after, ids.fk)), 'ON: its subtree moved with it', { df, fk: delta(before, after, ids.fk) });
  assert(!moved(before, after, ids.rootId) && !moved(before, after, ids.c1), 'ON: unselected tree nodes stay', after.pos);
  assert(after.floating.join() === before.floating.join() && after.edges.join() === before.edges.join(), 'ON: a Floating group drag keeps the structure', { f: after.floating });
  await undo(pageSend);
  undone = await pos(pageSend, ids.mmId);
  assert(JSON.stringify(undone.pos) === JSON.stringify(before.pos), 'ON: ONE Undo restores the group drag', undone.pos);

  // ===================== Auto Layout ON: a selected Branch node stays in the tree =====================
  ids = await seed(pageSend, { autoLayout: true });
  r1 = await nodeRect(pageSend, ids.c1);
  f2 = await nodeRect(pageSend, ids.f2);
  await clickMod(pageSend, r1.x, r1.y);
  await clickMod(pageSend, f2.x, f2.y, SHIFT);
  before = await pos(pageSend, ids.mmId);
  f2 = await nodeRect(pageSend, ids.f2);
  const S4 = await worldScale(pageSend, ids.f2);
  await dragMod(pageSend, f2.x, f2.y, f2.x + 45 * S4, f2.y + 15 * S4);
  after = await pos(pageSend, ids.mmId);
  assert(moved(before, after, ids.f2), 'ON mixed: the selected Floating node moved', delta(before, after, ids.f2));
  assert(!moved(before, after, ids.c1) && !moved(before, after, ids.g1), 'ON mixed: the selected Branch node stays where Auto Layout puts it', after.pos);
  assert(after.edges.join() === before.edges.join(), 'ON mixed: no re-parenting happened', after.edges);

  // A short drag of only Branch nodes (no structural drop target) changes nothing
  ids = await seed(pageSend, { autoLayout: true });
  r1 = await nodeRect(pageSend, ids.c1);
  r2 = await nodeRect(pageSend, ids.c2);
  await clickMod(pageSend, r1.x, r1.y);
  await clickMod(pageSend, r2.x, r2.y, SHIFT);
  before = await pos(pageSend, ids.mmId);
  r1 = await nodeRect(pageSend, ids.c1);
  const S5 = await worldScale(pageSend, ids.c1);
  await dragMod(pageSend, r1.x, r1.y, r1.x + 8 * S5, r1.y + 6 * S5);
  after = await pos(pageSend, ids.mmId);
  assert(after.edges.join() === before.edges.join() && after.floating.join() === before.floating.join(), 'ON: a short Branch-only group drag keeps the tree (no re-parent / detach)', after.edges);
  assert(JSON.stringify(after.pos) === JSON.stringify(before.pos), 'ON: a short Branch-only group drag leaves the layout untouched', after.pos);
  assert((await selection(pageSend)).join() === sorted(ids.c1, ids.c2).join(), 'ON: the selection survives', await selection(pageSend));

  console.log('  ✓ Step 56 passed');
}
