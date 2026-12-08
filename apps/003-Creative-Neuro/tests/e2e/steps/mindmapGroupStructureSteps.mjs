/**
 * Real-Chrome CDP E2E (#110 extension): a multi-selected group dragged in a MindMap mirrors single-node drag
 * structurally, including the SAME live preview. Real CDP mouse / keyboard input only (rules.md 9.1: no JS
 * .click() / dispatchEvent). The drag is HELD with the button down while the preview DOM is inspected.
 *
 * Semantics under test (docs/PRD.md MindMap story 22):
 *   - re-parent : drop on a node -> every top-level selected node becomes its child (attach preview shown)
 *   - re-order  : drop among siblings -> the group is one contiguous block (swap slot preview shown)
 *   - detach    : drop on empty space (Auto Layout ON) -> Floating, relative positions kept (detach preview shown)
 *   - mixed parents re-parent together; Esc cancels cleanly; ⌘ held suppresses the structural preview
 */
import { sleep, evalExpr, dispatchKey } from './cdpHelpers.mjs';
import { assert } from './diagramFrameParitySteps.mjs';
import { SHIFT, CMD, mouse, clickMod, nodeRect, worldScale, pos, selection, undo, sorted } from './mindmapMultiDragSteps.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';

async function seed(pageSend) {
  const ids = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed(); s.setThemeMode('light');
      const pid = s.addPage('MindMap group structure'); s.setActivePage(pid);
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
      ${STORE}.getState().setMindMapAutoLayout([mmId], true);
      ${STORE}.getState().setSelectedNodes([]);
      ${STORE}.getState().setActiveMindMapSelection(null);
      await sleep(500);
      return { mmId, rootId, c1, g1, c2, c3, c4, k2 };
    })()`
  );
  assert(ids?.mmId && ids.c4, 'Failed to seed the MindMap fixture', ids);
  return ids;
}

/** parent id of every node, children order per parent, floating ids. */
const structure = (pageSend, mmId) =>
  evalExpr(
    pageSend,
    `(() => { const d = ${STORE}.getState().nodes[${JSON.stringify(mmId)}].data.mindmap;
      const parent = {}; const kids = {};
      for (const e of d.edges) { if ((e.data?.edgeKind ?? 'branch') === 'connector') continue; parent[e.target] = e.source; (kids[e.source] ||= []).push(e.target); }
      return { parent, kids, floating: d.nodes.filter((n) => n.data.isFloating).map((n) => n.id).sort() }; })()`
  );

const count = (pageSend, kind) =>
  evalExpr(pageSend, `document.querySelectorAll("[data-testid='mindmap-drag-preview-${kind}']").length`);

/** Press on (sx,sy), move to (ex,ey) and LEAVE THE BUTTON DOWN so the live preview can be inspected. */
async function dragHold(pageSend, sx, sy, ex, ey, modifiers = 0, steps = 12) {
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(sx), y: Math.round(sy), button: 'none', buttons: 0, modifiers });
  await mouse(pageSend, 'mousePressed', sx, sy, modifiers);
  await sleep(40);
  for (let i = 1; i <= steps; i++) {
    await mouse(pageSend, 'mouseMoved', sx + ((ex - sx) * i) / steps, sy + ((ey - sy) * i) / steps, modifiers);
    await sleep(25);
  }
  await sleep(250);
}
async function release(pageSend, x, y, modifiers = 0) {
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'left', buttons: 0, modifiers, clickCount: 1 });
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

/** Screen point to release at so that `leadRect`'s box lands immediately right of `targetRect` (attach zone). */
const rightOf = (leadRect, targetRect) => ({
  ex: leadRect.x + (targetRect.right + 20 - leadRect.left),
  ey: leadRect.y + (targetRect.top - leadRect.top),
});

export async function runStep58MindMapGroupStructure(pageSend) {
  console.log('\n[E2E Step 58] MindMap: a multi-selected group re-parents / re-orders / detaches like a single node, with the same live preview (#110)...');

  // ===================== Re-parent: C2 + C3 onto Grand 1 =====================
  let ids = await seed(pageSend);
  await select(pageSend, [ids.c2, ids.c3]);
  let before = await structure(pageSend, ids.mmId);
  let lead = await nodeRect(pageSend, ids.c2);
  const g1 = await nodeRect(pageSend, ids.g1);
  let { ex, ey } = rightOf(lead, g1);
  await dragHold(pageSend, lead.x, lead.y, ex, ey);
  assert((await count(pageSend, 'attach')) >= 1, 're-parent: the drop-target (attach) preview is shown while the group is held over the target', await count(pageSend, 'attach'));
  assert((await count(pageSend, 'attach')) === 2, 're-parent: one attach slot per top-level node of the group', await count(pageSend, 'attach'));
  assert(JSON.stringify(await structure(pageSend, ids.mmId)) === JSON.stringify(before), 're-parent: the store is untouched during the live preview', await structure(pageSend, ids.mmId));
  await release(pageSend, ex, ey);
  let after = await structure(pageSend, ids.mmId);
  assert(after.parent[ids.c2] === ids.g1 && after.parent[ids.c3] === ids.g1, 're-parent: both selected nodes became children of the target', after.parent);
  assert(after.kids[ids.g1].join() === [ids.c2, ids.c3].join(), 're-parent: relative order preserved', after.kids[ids.g1]);
  assert(after.parent[ids.k2] === ids.c2, 're-parent: a selected node keeps its own subtree', after.parent);
  assert(!after.kids[ids.rootId]?.includes(ids.c2) && !after.kids[ids.rootId]?.includes(ids.c3), 're-parent: the nodes left their original parent', after.kids[ids.rootId]);
  assert((await count(pageSend, 'attach')) === 0, 're-parent: the preview is gone after the drop', await count(pageSend, 'attach'));
  await undo(pageSend);
  assert(JSON.stringify(await structure(pageSend, ids.mmId)) === JSON.stringify(before), 're-parent: ONE Undo restores the whole drop', await structure(pageSend, ids.mmId));

  // ===================== Re-parent onto one of the selected nodes themselves is not allowed =====================
  await select(pageSend, [ids.c2, ids.c3]);
  lead = await nodeRect(pageSend, ids.c3);
  const k2 = await nodeRect(pageSend, ids.k2);
  ({ ex, ey } = rightOf(lead, k2));
  await dragHold(pageSend, lead.x, lead.y, ex, ey);
  const selfAttach = await count(pageSend, 'attach');
  await release(pageSend, ex, ey);
  after = await structure(pageSend, ids.mmId);
  assert(selfAttach === 0, 'invalid drop: no attach preview over a selected node\'s own descendant', selfAttach);
  assert(after.parent[ids.k2] === ids.c2 && after.parent[ids.c2] !== ids.k2 && after.parent[ids.c3] !== ids.k2 && after.parent[ids.c3] !== ids.c2,
    'invalid drop: onto a descendant of a selected node never re-parents the group under it', after.parent);

  // ===================== Re-order: C1 + C2 inserted after C4 as one block =====================
  ids = await seed(pageSend);
  await select(pageSend, [ids.c1, ids.c2]);
  before = await structure(pageSend, ids.mmId);
  lead = await nodeRect(pageSend, ids.c1);
  const c4 = await nodeRect(pageSend, ids.c4);
  ex = lead.x + (c4.x - lead.x);
  ey = lead.y + (c4.y - lead.y) + 10;
  await dragHold(pageSend, lead.x, lead.y, ex, ey);
  assert((await count(pageSend, 'swap')) === 2, 're-order: the insertion (swap) slot preview is shown for the whole block', await count(pageSend, 'swap'));
  assert(JSON.stringify(await structure(pageSend, ids.mmId)) === JSON.stringify(before), 're-order: the store is untouched during the live preview', await structure(pageSend, ids.mmId));
  await release(pageSend, ex, ey);
  after = await structure(pageSend, ids.mmId);
  assert(after.kids[ids.rootId].join() === [ids.c3, ids.c4, ids.c1, ids.c2].join(), 're-order: the group is one contiguous block after the target, relative order kept', after.kids[ids.rootId]);
  assert(after.parent[ids.g1] === ids.c1 && after.parent[ids.k2] === ids.c2, 're-order: subtrees travel with their node', after.parent);
  await undo(pageSend);
  assert(JSON.stringify(await structure(pageSend, ids.mmId)) === JSON.stringify(before), 're-order: ONE Undo restores the order', await structure(pageSend, ids.mmId));

  // ===================== Detach (Auto Layout ON): C2 + C3 dropped on empty space =====================
  ids = await seed(pageSend);
  await select(pageSend, [ids.c2, ids.c3]);
  const posBefore = await pos(pageSend, ids.mmId);
  lead = await nodeRect(pageSend, ids.c2);
  const S = await worldScale(pageSend, ids.c2);
  ex = lead.x + 90 * S;
  ey = lead.y + 250 * S;
  await dragHold(pageSend, lead.x, lead.y, ex, ey);
  assert((await count(pageSend, 'detach')) >= 1, 'detach: the Floating (detach) preview is shown while the group is held over empty space', await count(pageSend, 'detach'));
  await release(pageSend, ex, ey);
  after = await structure(pageSend, ids.mmId);
  const posAfter = await pos(pageSend, ids.mmId);
  assert(after.floating.includes(ids.c2) && after.floating.includes(ids.c3), 'detach: both nodes became Floating', after.floating);
  assert(!after.parent[ids.c2] && !after.parent[ids.c3], 'detach: both left their parent', after.parent);
  assert(after.parent[ids.k2] === ids.c2, 'detach: the subtree stays with its node', after.parent);
  const relBefore = { x: posBefore.pos[ids.c3].x - posBefore.pos[ids.c2].x, y: posBefore.pos[ids.c3].y - posBefore.pos[ids.c2].y };
  const relAfter = { x: posAfter.pos[ids.c3].x - posAfter.pos[ids.c2].x, y: posAfter.pos[ids.c3].y - posAfter.pos[ids.c2].y };
  assert(JSON.stringify(relBefore) === JSON.stringify(relAfter), 'detach: the group keeps its relative positions', { relBefore, relAfter });
  await undo(pageSend);
  assert(JSON.stringify((await pos(pageSend, ids.mmId)).pos) === JSON.stringify(posBefore.pos), 'detach: ONE Undo restores every position', 'x');

  // ===================== Mixed parents (Grand 1 under C1 + Child 3 under Root) re-parent onto C4 =====================
  ids = await seed(pageSend);
  await select(pageSend, [ids.g1, ids.c3]);
  lead = await nodeRect(pageSend, ids.c3);
  const c4b = await nodeRect(pageSend, ids.c4);
  ({ ex, ey } = rightOf(lead, c4b));
  await dragHold(pageSend, lead.x, lead.y, ex, ey);
  assert((await count(pageSend, 'attach')) === 2, 'mixed: attach preview for every top-level node of a mixed-parent group', await count(pageSend, 'attach'));
  await release(pageSend, ex, ey);
  after = await structure(pageSend, ids.mmId);
  assert(after.parent[ids.g1] === ids.c4 && after.parent[ids.c3] === ids.c4, 'mixed: nodes from different parents all joined the new parent', after.parent);

  // ===================== Esc cancels cleanly =====================
  ids = await seed(pageSend);
  await select(pageSend, [ids.c2, ids.c3]);
  before = await structure(pageSend, ids.mmId);
  const posBeforeEsc = (await pos(pageSend, ids.mmId)).pos;
  lead = await nodeRect(pageSend, ids.c2);
  const g1e = await nodeRect(pageSend, ids.g1);
  ({ ex, ey } = rightOf(lead, g1e));
  await dragHold(pageSend, lead.x, lead.y, ex, ey);
  assert((await count(pageSend, 'attach')) >= 1, 'Esc: the preview is up before cancelling', await count(pageSend, 'attach'));
  await dispatchKey(pageSend, { key: 'Escape', code: 'Escape', keyCode: 27 });
  await sleep(200);
  assert((await count(pageSend, 'attach')) === 0, 'Esc: the preview disappears', await count(pageSend, 'attach'));
  await release(pageSend, ex, ey);
  assert(JSON.stringify(await structure(pageSend, ids.mmId)) === JSON.stringify(before), 'Esc: nothing was re-parented', await structure(pageSend, ids.mmId));
  assert(JSON.stringify((await pos(pageSend, ids.mmId)).pos) === JSON.stringify(posBeforeEsc), 'Esc: nothing moved', 'x');
  assert((await selection(pageSend)).join() === sorted(ids.c2, ids.c3).join(), 'Esc: the selection is kept', await selection(pageSend));

  // ===================== ⌘ held during the drag suppresses the structural preview (same as a single node) =====================
  ids = await seed(pageSend);
  await select(pageSend, [ids.c2, ids.c3]);
  lead = await nodeRect(pageSend, ids.c2);
  const g1c = await nodeRect(pageSend, ids.g1);
  ({ ex, ey } = rightOf(lead, g1c));
  await dragHold(pageSend, lead.x, lead.y, ex, ey, CMD);
  assert((await count(pageSend, 'attach')) === 0 && (await count(pageSend, 'swap')) === 0, '⌘: no attach / swap preview while ⌘ is held', { a: await count(pageSend, 'attach') });
  await release(pageSend, ex, ey, CMD);
  after = await structure(pageSend, ids.mmId);
  assert(after.parent[ids.c2] !== ids.g1 && after.parent[ids.c3] !== ids.g1, '⌘: dropping with ⌘ does not re-parent onto the target', after.parent);
  assert(after.floating.includes(ids.c2) && after.floating.includes(ids.c3), '⌘: dropping with ⌘ detaches the Branch nodes like a single node does', after.floating);

  console.log('  ✓ Step 58 passed');
}
