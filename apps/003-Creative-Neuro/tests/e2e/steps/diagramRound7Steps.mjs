/**
 * Real-Chrome CDP E2E for PR #88 round 7 todos (#85, #89). Real CDP input only (rules.md 9.1):
 *  - #85: a ctrl + pure vertical wheel (deltaX 0, fractional deltaY: what a Logitech side wheel mapped to
 *         "zoom" sends) over the Mermaid editor scrolls it horizontally on Page and Focus, and leaves the
 *         canvas viewport alone; the same ctrl wheel over the canvas still zooms.
 *  - #89: Diagram connector and inner-node Floating Action Bars have the drag handle; dragging it moves
 *         the bar and it stays at the dragged canvas coordinate (moves with the viewport pan, no snap back),
 *         at a non-1 Diagram zoom.
 */
import { sleep, evalExpr, clickAt } from './cdpHelpers.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const CTRL = 2;

function assert(cond, message, detail) {
  if (!cond) throw new Error(`${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
}

const mouseMove = (pageSend, x, y, buttons = 0) =>
  pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(x), y: Math.round(y), button: buttons ? 'left' : 'none', buttons });

async function realDrag(pageSend, from, to, steps = 8) {
  await mouseMove(pageSend, from.x, from.y);
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(from.x), y: Math.round(from.y), button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= steps; i++) {
    await mouseMove(pageSend, from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps, 1);
    await sleep(25);
  }
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(to.x), y: Math.round(to.y), button: 'left', buttons: 0 });
  await sleep(350);
}

const ctrlWheel = async (pageSend, x, y, dy) => {
  await mouseMove(pageSend, x, y);
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(x), y: Math.round(y), deltaX: 0, deltaY: dy, modifiers: CTRL });
  await sleep(150);
};

const rectOf = (pageSend, selector) =>
  evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; })()`
  );

async function makeDiagram(pageSend, title) {
  return evalExpr(
    pageSend,
    `(async () => { const s = () => ${STORE}.getState();
      const pid = s().addPage(${JSON.stringify(title)}); s().setActivePage(pid);
      s().setViewport(pid, { x: 0, y: 0, zoom: 1 }); s().setSelectedNodes([]); s().setSelectedEdges([]);
      const diagId = s().addNode({ type: 'diagram', position: { x: 60, y: 90 }, width: 760, height: 460, locked: false, data: { label: 'R7', title: 'R7', locked: false } });
      const a = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 60, y: 120 }, data: { label: 'A', shapeType: 'rectangle' } });
      const b = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 300, y: 200 }, data: { label: 'B', shapeType: 'rectangle' } });
      const eid = s().addDiagramInnerEdge(diagId, { source: a, target: b });
      s().setDiagramViewport(diagId, { x: 0, y: 0, zoom: 1.5 });
      s().setDiagramMode(diagId, 'editing'); s().setDiagramMermaidPanelOpen(diagId, true);
      s().setDiagramMermaidCode(diagId, 'flowchart TB\\n  rec_9["' + 'long-'.repeat(150) + '"]');
      await new Promise((r) => setTimeout(r, 900)); return { diagId, a, b, eid }; })()`
  );
}

const diagVp = (pageSend, diagId) => evalExpr(pageSend, `${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram.viewport`);
const pageVp = (pageSend) => evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); return s.pages[s.activePageId].viewport; })()`);

async function ctrlWheelChecks(pageSend, scope, diagId, label) {
  const sel = `${scope} [data-testid='diagram-mermaid-panel-${diagId}'] .cm-scroller`;
  const sc = await rectOf(pageSend, sel);
  assert(sc, `${label}: Mermaid editor must render`);
  const scrollLeft = () => evalExpr(pageSend, `document.querySelector(${JSON.stringify(sel)}).scrollLeft`);
  const overflow = await evalExpr(pageSend, `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e.scrollWidth > e.clientWidth; })()`);
  assert(overflow, `${label}: long line must overflow horizontally`);
  const vp0 = { page: await pageVp(pageSend), diag: await diagVp(pageSend, diagId) };
  const l0 = await scrollLeft();
  await ctrlWheel(pageSend, sc.cx, sc.cy, -40.1177);
  await ctrlWheel(pageSend, sc.cx, sc.cy, -40.1177);
  const l1 = await scrollLeft();
  assert(l1 >= l0 + 60, `${label}: ctrl + vertical wheel (deltaX 0, deltaY -40.1177) must scroll the editor right (direction matches the side wheel)`, { l0, l1 });
  await ctrlWheel(pageSend, sc.cx, sc.cy, 2.087);
  const l2 = await scrollLeft();
  assert(l2 < l1 && l2 >= l1 - 4, `${label}: ctrl + deltaY 2.087 must scroll the editor left by about 2px`, { l1, l2 });
  const vp1 = { page: await pageVp(pageSend), diag: await diagVp(pageSend, diagId) };
  assert(JSON.stringify(vp0) === JSON.stringify(vp1), `${label}: canvas viewport must be unchanged by the editor wheel`, { vp0, vp1 });
  console.log(`  ✓ ${label}: ctrl+vertical wheel scrolled the editor ${l0} -> ${l1} -> ${l2}, canvas viewport unchanged`);
}

async function ctrlWheelCanvasZooms(pageSend, scope, diagId, label) {
  const world = await rectOf(pageSend, `${scope} [data-diagram-world='true']`);
  assert(world, `${label}: diagram world must render`);
  const before = { page: await pageVp(pageSend), diag: await diagVp(pageSend, diagId) };
  const panelLeft = await evalExpr(
    pageSend,
    `document.querySelector(${JSON.stringify(`${scope} [data-testid='diagram-mermaid-panel-${diagId}']`)}).getBoundingClientRect().left`
  );
  await ctrlWheel(pageSend, Math.min(world.l + 120, panelLeft - 40), world.t + 60, -60);
  const after = { page: await pageVp(pageSend), diag: await diagVp(pageSend, diagId) };
  assert(JSON.stringify(before) !== JSON.stringify(after), `${label}: ctrl wheel over the canvas must still zoom`, { before, after });
  console.log(`  ✓ ${label}: ctrl wheel over the canvas still zooms`);
  // Put the fixture back to a known view (zoom changes would otherwise skew the bar checks below).
  await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); s.setViewport(s.activePageId, ${JSON.stringify(before.page)}); s.setDiagramViewport(${JSON.stringify(diagId)}, ${JSON.stringify(before.diag)}); })()`);
  await sleep(500);
}

export async function barDragScenario(pageSend, scope, diagId, label, kind, anchorSel) {
  const barSel = `${scope} [data-testid='diagram-inner-floating-bar-${diagId}']`;
  const innerSel = `${barSel} [data-testid='${kind}-floating-action-bar']`;
  const handleSel = `${barSel} [data-testid='floating-bar-drag-handle']`;
  let handle = await rectOf(pageSend, handleSel);
  if (handle) {
    // The wide connector bar can start left of the diagram frame: pan (real state, no layout hack) until its handle is inside.
    const frame = await evalExpr(pageSend, `(() => { const e = document.querySelector(${JSON.stringify(scope)}); const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, b: r.bottom, scale: r.width / e.offsetWidth }; })()`);
    const pad = 40;
    const dx = Math.max(0, frame.l + pad - handle.cx);
    // Vertical: keep the whole 60px under the handle inside the frame (the frame is shorter than the window).
    const dy = handle.cy > frame.b - pad ? frame.b - pad - handle.cy : handle.cy < frame.t + pad ? frame.t + pad - handle.cy : 0;
    if (dx > 0 || dy !== 0) {
      const v = await diagVp(pageSend, diagId);
      await evalExpr(pageSend, `${STORE}.getState().setDiagramViewport(${JSON.stringify(diagId)}, { x: ${v.x + dx / frame.scale}, y: ${v.y + dy / frame.scale}, zoom: ${v.zoom} })`);
      await sleep(400);
      handle = await rectOf(pageSend, handleSel);
    }
  }
  assert(handle, `${label}: the ${kind} Floating Action Bar must have a drag handle (floating-bar-drag-handle)`);
  const bar0 = await rectOf(pageSend, innerSel);
  const anchor0 = await rectOf(pageSend, anchorSel);
  assert(handle.cx > 0 && handle.cy > 0, `${label}: handle must be on screen`, handle);
  const hit = await evalExpr(
    pageSend,
    `(() => { const e = document.elementFromPoint(${handle.cx}, ${handle.cy}); const h = document.querySelector(${JSON.stringify(handleSel)}); return { ok: Boolean(e && h && (e === h || h.contains(e))), tag: e ? (e.getAttribute('data-testid') || e.tagName) : null, cls: e ? String(e.className).slice(0, 120) : null, chain: (() => { const c = []; let n = e; while (n && c.length < 6) { c.push((n.getAttribute && (n.getAttribute('data-testid') || n.getAttribute('data-id'))) || n.tagName); n = n.parentElement; } return c; })(), win: [innerWidth, innerHeight], stack: document.elementsFromPoint(${handle.cx}, ${handle.cy}).slice(0, 8).map((n) => (n.getAttribute('data-testid') || n.getAttribute('data-id') || n.tagName) + ':' + Math.round(n.getBoundingClientRect().top) + '-' + Math.round(n.getBoundingClientRect().bottom)), scope: (() => { const r = document.querySelector(${JSON.stringify(scope)}).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })() }; })()`
  );
  assert(hit.ok, `${label}: the drag handle must be the topmost element at its centre (hit-test)`, { hit, handle });
  await realDrag(pageSend, { x: handle.cx, y: handle.cy }, { x: handle.cx + 60, y: handle.cy + 45 });
  const bar1 = await rectOf(pageSend, innerSel);
  assert(
    Math.abs(bar1.l - bar0.l - 60) <= 3 && Math.abs(bar1.t - bar0.t - 45) <= 3,
    `${label}: dragging the handle must move the ${kind} bar by the pointer delta (screen px, zoom aware)`,
    { bar0, bar1 }
  );
  // Pan the diagram viewport: the bar stays at its dragged canvas coordinate (moves with the pan, no snap back).
  const vp = await diagVp(pageSend, diagId);
  const sc = await evalExpr(pageSend, `(() => { const e = document.querySelector(${JSON.stringify(scope)}); return e.getBoundingClientRect().width / e.offsetWidth; })()`);
  await evalExpr(pageSend, `${STORE}.getState().setDiagramViewport(${JSON.stringify(diagId)}, { x: ${vp.x + 70}, y: ${vp.y + 30}, zoom: ${vp.zoom} })`);
  await sleep(400);
  const bar2 = await rectOf(pageSend, innerSel);
  const anchor2 = await rectOf(pageSend, anchorSel);
  assert(bar2, `${label}: bar must survive the pan`);
  const adx = anchor2.l - anchor0.l;
  const ady = anchor2.t - anchor0.t;
  assert(Math.abs(adx - 70 * sc) <= 3 && Math.abs(ady - 30 * sc) <= 3, `${label}: sanity, the anchor must have panned by (70,30) CSS px`, { anchor0, anchor2 });
  assert(
    Math.abs(bar2.l - bar1.l - adx) <= 3 && Math.abs(bar2.t - bar1.t - ady) <= 3,
    `${label}: the dragged ${kind} bar stays put in canvas coordinates after the viewport pans`,
    { bar1, bar2, adx, ady }
  );
  console.log(`  ✓ ${label}: ${kind} bar handle drags (${Math.round(bar1.l - bar0.l)},${Math.round(bar1.t - bar0.t)}) and stays at its canvas coordinate after a pan`);
}

export const select = (pageSend, diagId, nodeIds, edgeIds) =>
  evalExpr(
    pageSend,
    `${STORE}.getState().setActiveDiagramSelection({ diagramPath: [${JSON.stringify(diagId)}], nodeIds: ${JSON.stringify(nodeIds)}, edgeIds: ${JSON.stringify(edgeIds)}, editingItemId: null })`
  );

export async function runStep39Round7(pageSend) {
  console.log('\n[E2E Step 39] Verifying PR #88 round 7 (#85 ctrl+vertical wheel scrolls the Mermaid editor, #89 Diagram bar drag handles)...');
  const { diagId, a, eid } = await makeDiagram(pageSend, 'Step39');
  const scopePage = `[data-testid='diagram-node-${diagId}']`;
  const nodeA = (scope) => `${scope} [data-testid='diagram-inner-node-${a}']`;

  // ---- #85 Page ----
  await ctrlWheelChecks(pageSend, scopePage, diagId, 'Page editor');
  await ctrlWheelCanvasZooms(pageSend, scopePage, diagId, 'Page canvas');

  // ---- #89 bars, Page ----
  await select(pageSend, diagId, [], [eid]);
  await sleep(500);
  await barDragScenario(pageSend, scopePage, diagId, 'Page diagram connector bar', 'edge', nodeA(scopePage));
  await select(pageSend, diagId, [a], []);
  await sleep(500);
  await barDragScenario(pageSend, scopePage, diagId, 'Page diagram node bar', 'node', nodeA(scopePage));

  // ---- #85 + #89 Focus ----
  const fb = await rectOf(pageSend, `[data-testid='diagram-focus-${diagId}']`);
  assert(fb, 'Focus button must render');
  await clickAt(pageSend, fb.cx, fb.cy);
  await sleep(800);
  const scopeFocus = `[data-testid='focus-diagram-modal']`;
  assert(await evalExpr(pageSend, `Boolean(document.querySelector("${scopeFocus}"))`), 'Focus modal must open');
  await ctrlWheelChecks(pageSend, scopeFocus, diagId, 'Focus editor');
  await ctrlWheelCanvasZooms(pageSend, scopeFocus, diagId, 'Focus canvas');
  await select(pageSend, diagId, [], [eid]);
  await sleep(1200);
  await barDragScenario(pageSend, scopeFocus, diagId, 'Focus diagram connector bar', 'edge', nodeA(scopeFocus));
  const done = await rectOf(pageSend, `[data-testid='focus-diagram-done']`);
  await clickAt(pageSend, done.cx, done.cy);
  await sleep(600);
  console.log('  ✓ Step 39 passed');
}
