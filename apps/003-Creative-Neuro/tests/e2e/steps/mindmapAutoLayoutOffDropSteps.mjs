/**
 * Real-Chrome CDP E2E (#110 follow-up): with Auto Layout OFF a drag that changes structure (attach to another node,
 * re-order among siblings, detach to Floating; single node and multi-selected group) drops the nodes EXACTLY where
 * the pointer released them. The subtree travels rigidly with its root, the group keeps its shape, no other node is
 * re-laid out, and the live preview only shows the branch change / target highlight (never a relocated slot).
 * Real CDP mouse input only (rules.md 9.1: no JS .click() / dispatchEvent). Drags are scaled by the world zoom.
 *
 * Semantics under test (docs/PRD.md MindMap story 22): Auto Layout: OFF -> structure changes, positions follow the pointer.
 */
import { sleep, evalExpr } from './cdpHelpers.mjs';
import { assert } from './diagramFrameParitySteps.mjs';
import { SHIFT, mouse, clickMod, nodeRect, worldScale, pos, selection, undo, sorted } from './mindmapMultiDragSteps.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const TOL = 3; // screen px (world coordinates are integers; one world px = `worldScale` screen px)

async function seed(pageSend) {
  const ids = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed(); s.setThemeMode('light');
      const pid = s.addPage('MindMap Auto Layout OFF drop'); s.setActivePage(pid);
      await sleep(250);
      const mmId = ${STORE}.getState().addNode({ type: 'mindmap', position: { x: 60, y: 60 }, width: 1000, height: 640, data: { label: 'MM', title: 'MM' } });
      ${STORE}.getState().setMindMapMode([mmId], 'editing');
      const rootId = ${STORE}.getState().nodes[mmId].data.mindmap.mainRootId;
      const c1 = ${STORE}.getState().addMindMapChild([mmId], rootId, 'Child 1');
      const g1 = ${STORE}.getState().addMindMapChild([mmId], c1, 'Grand 1');
      const c2 = ${STORE}.getState().addMindMapChild([mmId], rootId, 'Child 2');
      const c3 = ${STORE}.getState().addMindMapChild([mmId], rootId, 'Child 3');
      const c4 = ${STORE}.getState().addMindMapChild([mmId], rootId, 'Child 4');
      const k2 = ${STORE}.getState().addMindMapChild([mmId], c2, 'Kid of 2');
      ${STORE}.getState().setMindMapAutoLayout([mmId], false);
      ${STORE}.getState().setSelectedNodes([]);
      ${STORE}.getState().setActiveMindMapSelection(null);
      await sleep(500);
      return { mmId, rootId, c1, g1, c2, c3, c4, k2 };
    })()`
  );
  assert(ids?.mmId && ids.c4, 'Failed to seed the MindMap fixture', ids);
  return ids;
}

const structure = (pageSend, mmId) =>
  evalExpr(
    pageSend,
    `(() => { const d = ${STORE}.getState().nodes[${JSON.stringify(mmId)}].data.mindmap;
      const parent = {}; const kids = {};
      for (const e of d.edges) { if ((e.data?.edgeKind ?? 'branch') === 'connector') continue; parent[e.target] = e.source; (kids[e.source] ||= []).push(e.target); }
      return { parent, kids, autoLayout: d.autoLayout, floating: d.nodes.filter((n) => n.data.isFloating).map((n) => n.id).sort() }; })()`
  );

const count = (pageSend, kind) =>
  evalExpr(pageSend, `document.querySelectorAll("[data-testid='mindmap-drag-preview-${kind}']").length`);
const previewRects = (pageSend, kind) =>
  evalExpr(
    pageSend,
    `Array.from(document.querySelectorAll("[data-testid='mindmap-drag-preview-${kind}']")).map((el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })`
  );

async function dragHold(pageSend, sx, sy, ex, ey, steps = 12) {
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(sx), y: Math.round(sy), button: 'none', buttons: 0, modifiers: 0 });
  await mouse(pageSend, 'mousePressed', sx, sy);
  await sleep(40);
  for (let i = 1; i <= steps; i++) {
    await mouse(pageSend, 'mouseMoved', sx + ((ex - sx) * i) / steps, sy + ((ey - sy) * i) / steps);
    await sleep(25);
  }
  await sleep(250);
}
async function release(pageSend, x, y) {
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'left', buttons: 0, modifiers: 0, clickCount: 1 });
  await sleep(300);
}
async function select(pageSend, ids) {
  const first = await nodeRect(pageSend, ids[0]);
  await clickMod(pageSend, first.x, first.y);
  for (const id of ids.slice(1)) {
    const r = await nodeRect(pageSend, id);
    await clickMod(pageSend, r.x, r.y, SHIFT);
  }
  assert((await selection(pageSend)).join() === sorted(...ids).join(), 'Shift-click multi-selects the group', await selection(pageSend));
}
const rightOf = (leadRect, targetRect) => ({
  ex: leadRect.x + (targetRect.right + 20 - leadRect.left),
  ey: leadRect.y + (targetRect.top - leadRect.top),
});
const near = (a, b, tol = TOL) => Math.abs(a - b) <= tol;

/** Every node of `movedIds` sits where it started plus exactly `delta` world px (rigid); every other node did not move at all. */
function assertRigid(before, after, movedIds, delta, label) {
  const moved = new Set(movedIds);
  for (const id of Object.keys(before.pos)) {
    const b = before.pos[id];
    const a = after.pos[id];
    if (moved.has(id)) {
      assert(Math.abs(a.x - b.x - delta.dx) <= 1 && Math.abs(a.y - b.y - delta.dy) <= 1, `${label}: ${id} travelled rigidly by the drag delta`, { b, a, delta });
    } else {
      assert(a.x === b.x && a.y === b.y, `${label}: ${id} was NOT re-laid out`, { b, a });
    }
  }
}
const worldDelta = (before, after, id) => ({ dx: after.pos[id].x - before.pos[id].x, dy: after.pos[id].y - before.pos[id].y });

async function landsUnderPointer(pageSend, id, ex, ey, label) {
  const r = await nodeRect(pageSend, id);
  assert(near(r.x, ex) && near(r.y, ey), `${label}: the node's centre is exactly under the release point`, { r, ex, ey });
}

export async function runStep59MindMapAutoLayoutOffDrop(pageSend) {
  console.log('\n[E2E Step 59] MindMap (Auto Layout OFF): structural drops land exactly under the pointer, no re-layout, preview shows only the branch change (#110)...');

  // ===================== Single node attach: C2 (+ kid) onto Grand 1 =====================
  let ids = await seed(pageSend);
  let before = await pos(pageSend, ids.mmId);
  let lead = await nodeRect(pageSend, ids.c2);
  let g1 = await nodeRect(pageSend, ids.g1);
  let { ex, ey } = rightOf(lead, g1);
  await dragHold(pageSend, lead.x, lead.y, ex, ey);
  assert((await count(pageSend, 'attach')) === 1, 'attach: the drop-target highlight is shown', await count(pageSend, 'attach'));
  const [hl] = await previewRects(pageSend, 'attach');
  assert(near(hl.x, g1.x) && near(hl.y, g1.y), 'attach: the highlight sits on the TARGET node, not on a relocated slot', { hl, g1 });
  await landsUnderPointer(pageSend, ids.c2, ex, ey, 'attach (live preview)');
  await release(pageSend, ex, ey);
  let st = await structure(pageSend, ids.mmId);
  assert(st.autoLayout === false, 'Auto Layout is still OFF', st.autoLayout);
  assert(st.parent[ids.c2] === ids.g1, 'attach: C2 became a child of Grand 1', st.parent);
  let after = await pos(pageSend, ids.mmId);
  await landsUnderPointer(pageSend, ids.c2, ex, ey, 'attach (after drop)');
  assertRigid(before, after, [ids.c2, ids.k2], worldDelta(before, after, ids.c2), 'attach');
  await undo(pageSend);
  assert(JSON.stringify((await pos(pageSend, ids.mmId)).pos) === JSON.stringify(before.pos), 'attach: ONE Undo restores every position', 'x');

  // ===================== Single node re-order: C1 below C4 =====================
  ids = await seed(pageSend);
  before = await pos(pageSend, ids.mmId);
  lead = await nodeRect(pageSend, ids.c1);
  const c4 = await nodeRect(pageSend, ids.c4);
  ex = lead.x + (c4.x - lead.x);
  ey = lead.y + (c4.y - lead.y) + 10;
  await dragHold(pageSend, lead.x, lead.y, ex, ey);
  assert((await count(pageSend, 'swap')) === 1, 're-order: the insertion preview is shown', await count(pageSend, 'swap'));
  const [sw] = await previewRects(pageSend, 'swap');
  assert(near(sw.x, c4.x) && near(sw.y, c4.y), 're-order: the highlight sits on the target sibling, not on a relocated slot', { sw, c4 });
  await release(pageSend, ex, ey);
  st = await structure(pageSend, ids.mmId);
  assert(st.kids[ids.rootId].join() === [ids.c2, ids.c3, ids.c4, ids.c1].join(), 're-order: C1 is now after C4', st.kids[ids.rootId]);
  after = await pos(pageSend, ids.mmId);
  await landsUnderPointer(pageSend, ids.c1, ex, ey, 're-order (after drop)');
  assertRigid(before, after, [ids.c1, ids.g1], worldDelta(before, after, ids.c1), 're-order');

  // ===================== Single node detach: C2 (+ kid) dropped on empty space =====================
  ids = await seed(pageSend);
  before = await pos(pageSend, ids.mmId);
  lead = await nodeRect(pageSend, ids.c2);
  const S = await worldScale(pageSend, ids.c2);
  ex = lead.x + 90 * S;
  ey = lead.y + 250 * S;
  await dragHold(pageSend, lead.x, lead.y, ex, ey);
  assert((await count(pageSend, 'detach')) >= 1, 'detach: the Floating preview is shown', await count(pageSend, 'detach'));
  await release(pageSend, ex, ey);
  st = await structure(pageSend, ids.mmId);
  assert(st.floating.includes(ids.c2) && !st.parent[ids.c2], 'detach: C2 became Floating', st);
  after = await pos(pageSend, ids.mmId);
  await landsUnderPointer(pageSend, ids.c2, ex, ey, 'detach (after drop)');
  assertRigid(before, after, [ids.c2, ids.k2], worldDelta(before, after, ids.c2), 'detach');

  // ===================== Group attach: C2 + C3 onto Grand 1 =====================
  ids = await seed(pageSend);
  await select(pageSend, [ids.c2, ids.c3]);
  before = await pos(pageSend, ids.mmId);
  lead = await nodeRect(pageSend, ids.c2);
  g1 = await nodeRect(pageSend, ids.g1);
  ({ ex, ey } = rightOf(lead, g1));
  await dragHold(pageSend, lead.x, lead.y, ex, ey);
  assert((await count(pageSend, 'attach')) === 1, 'group attach: ONE target highlight (no relocated slot per node)', await count(pageSend, 'attach'));
  const [ghl] = await previewRects(pageSend, 'attach');
  assert(near(ghl.x, g1.x) && near(ghl.y, g1.y), 'group attach: the highlight sits on the target node', { ghl, g1 });
  await release(pageSend, ex, ey);
  st = await structure(pageSend, ids.mmId);
  assert(st.parent[ids.c2] === ids.g1 && st.parent[ids.c3] === ids.g1, 'group attach: both became children of Grand 1', st.parent);
  after = await pos(pageSend, ids.mmId);
  await landsUnderPointer(pageSend, ids.c2, ex, ey, 'group attach (after drop)');
  assertRigid(before, after, [ids.c2, ids.c3, ids.k2], worldDelta(before, after, ids.c2), 'group attach');

  // ===================== Group re-order: C1 + C2 after C4 =====================
  ids = await seed(pageSend);
  await select(pageSend, [ids.c1, ids.c2]);
  before = await pos(pageSend, ids.mmId);
  lead = await nodeRect(pageSend, ids.c1);
  const c4g = await nodeRect(pageSend, ids.c4);
  ex = lead.x + (c4g.x - lead.x);
  ey = lead.y + (c4g.y - lead.y) + 10;
  await dragHold(pageSend, lead.x, lead.y, ex, ey);
  assert((await count(pageSend, 'swap')) === 1, 'group re-order: one insertion highlight', await count(pageSend, 'swap'));
  await release(pageSend, ex, ey);
  st = await structure(pageSend, ids.mmId);
  assert(st.kids[ids.rootId].join() === [ids.c3, ids.c4, ids.c1, ids.c2].join(), 'group re-order: contiguous block after C4', st.kids[ids.rootId]);
  after = await pos(pageSend, ids.mmId);
  await landsUnderPointer(pageSend, ids.c1, ex, ey, 'group re-order (after drop)');
  assertRigid(before, after, [ids.c1, ids.c2, ids.g1, ids.k2], worldDelta(before, after, ids.c1), 'group re-order');

  // ===================== Group detach: C2 + C3 dropped on empty space =====================
  ids = await seed(pageSend);
  await select(pageSend, [ids.c2, ids.c3]);
  before = await pos(pageSend, ids.mmId);
  lead = await nodeRect(pageSend, ids.c2);
  ex = lead.x + 90 * S;
  ey = lead.y + 250 * S;
  await dragHold(pageSend, lead.x, lead.y, ex, ey);
  assert((await count(pageSend, 'detach')) >= 1, 'group detach: the Floating preview is shown', await count(pageSend, 'detach'));
  await release(pageSend, ex, ey);
  st = await structure(pageSend, ids.mmId);
  assert(st.floating.includes(ids.c2) && st.floating.includes(ids.c3), 'group detach: both became Floating', st.floating);
  after = await pos(pageSend, ids.mmId);
  await landsUnderPointer(pageSend, ids.c2, ex, ey, 'group detach (after drop)');
  assertRigid(before, after, [ids.c2, ids.c3, ids.k2], worldDelta(before, after, ids.c2), 'group detach');

  console.log('  ✓ Step 59 passed');
}
