/**
 * Real-Chrome CDP E2E (#97 follow-ups): (52) an object created on top of an expanded Frame belongs to it
 * at once; (53) a right-click context menu on Diagram inner objects with Page parity ("Delete with Content").
 * Real CDP mouse / keyboard input only (rules.md 9.1: no JS .click() / dispatchEvent). Each gesture runs on the
 * Page first (the reference), then inside a Diagram (Editing), then in Diagram Focus.
 */
import fs from 'node:fs';
import path from 'node:path';
import { sleep, evalExpr, clickAt, dblClickAt, dispatchKey, pressModKey } from './cdpHelpers.mjs';
import { assert, seedDiagramWithFrame, seedPageFrame, worldToClient, readDiagram } from './diagramFrameParitySteps.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';

async function shot(pageSend, screenshotsDir, name) {
  if (!screenshotsDir) return;
  const ss = await pageSend('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(screenshotsDir, name), Buffer.from(ss.result.data, 'base64'));
  console.log(`  (real Chrome viewport screenshot: ${name})`);
}

const rectOf = (pageSend, selector) =>
  evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
  );

const pageNodes = (pageSend) =>
  evalExpr(
    pageSend,
    `(() => { const s = ${STORE}.getState(); return Object.values(s.nodes).filter((n) => s.pages[s.activePageId].nodeIds.includes(n.id))
      .map((n) => ({ id: n.id, type: n.type, parentId: n.parentId ?? null, x: n.position.x, y: n.position.y })); })()`
  );

// -------------------------------------------------------------------------------------------------
// Step 52: a node created directly on an expanded Frame belongs to that Frame immediately
// -------------------------------------------------------------------------------------------------
export async function runStep52CreateOnFrame(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 52] A node created on top of an expanded Frame joins it immediately: Page, then Diagram (#97)...');

  // ---- Page reference: double-click the empty Frame body ----
  const pf = await seedPageFrame(pageSend, 'Create on Frame Page');
  await evalExpr(pageSend, `${STORE}.setState({ lastCreatedNodeType: 'shape' })`);
  const before = (await pageNodes(pageSend)).map((n) => n.id);
  await dblClickAt(pageSend, pf.left + pf.width / 2, pf.top + pf.height * 0.7);
  await sleep(350);
  await dispatchKey(pageSend, { key: 'Escape', code: 'Escape', keyCode: 27 });
  await sleep(150);
  let nodes = await pageNodes(pageSend);
  let created = nodes.filter((n) => !before.includes(n.id));
  assert(created.length === 1, 'Page: double-click on the Frame body creates one node', created);
  assert(created[0].parentId === pf.id, 'Page: the node created by double-click is a child of the Frame at once', created[0]);
  assert(created[0].x >= 0 && created[0].x < 420 && created[0].y >= 0 && created[0].y < 300, 'Page: its position is Frame-relative', created[0]);

  // Undo removes it in one step
  await pressModKey(pageSend, 'z', 90);
  await sleep(300);
  nodes = await pageNodes(pageSend);
  assert(!nodes.some((n) => n.id === created[0].id) && nodes.some((n) => n.id === pf.id), 'Page: one Undo removes the node and keeps the Frame', nodes.map((n) => n.id));

  // ---- Page reference: Shape tool click on the Frame body ----
  const pf2 = await seedPageFrame(pageSend, 'Create on Frame Page tool');
  const before2 = (await pageNodes(pageSend)).map((n) => n.id);
  await evalExpr(pageSend, `${STORE}.getState().setToolMode('shape')`);
  await sleep(100);
  await clickAt(pageSend, pf2.left + pf2.width / 2, pf2.top + pf2.height * 0.7);
  await sleep(350);
  created = (await pageNodes(pageSend)).filter((n) => !before2.includes(n.id));
  assert(created.length === 1 && created[0].parentId === pf2.id, 'Page: a Shape tool click on the Frame body creates a child of the Frame', created);

  // ---- Diagram: double-click ----
  const { diagId } = await seedDiagramWithFrame(pageSend, 'Create on Frame Diagram');
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}]); ${STORE}.setState({ lastCreatedNodeType: 'shape' })`);
  await sleep(150);
  const p = await worldToClient(pageSend, 40 + 210, 40 + 230);
  await dblClickAt(pageSend, p.x, p.y);
  await sleep(350);
  await dispatchKey(pageSend, { key: 'Escape', code: 'Escape', keyCode: 27 });
  await sleep(150);
  let d = await readDiagram(pageSend, diagId);
  const dc = d.nodes.filter((n) => !['fF', 'fa', 'fb'].includes(n.id));
  assert(dc.length === 1, 'Diagram: double-click on the Frame body creates one node', d.nodes.map((n) => n.id));
  assert(dc[0].parentId === 'fF', 'Diagram: the node created by double-click is a child of the Frame at once', dc[0]);
  assert(dc[0].x >= 0 && dc[0].x < 420 && dc[0].y >= 0 && dc[0].y < 300, 'Diagram: its position is Frame-relative', dc[0]);
  await shot(pageSend, screenshotsDir, '52_diagram_create_on_frame.png');

  await pressModKey(pageSend, 'z', 90);
  await sleep(300);
  d = await readDiagram(pageSend, diagId);
  assert(d.nodes.length === 3 && d.nodes.some((n) => n.id === 'fF'), 'Diagram: one Undo removes the created node and keeps the Frame', d.nodes.map((n) => n.id));

  // ---- Diagram: Shape tool click ----
  const host = (await seedDiagramWithFrame(pageSend, 'Create on Frame Diagram tool')).diagId;
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(host)}]); ${STORE}.getState().setToolMode('shape')`);
  await sleep(100);
  const q = await worldToClient(pageSend, 40 + 300, 40 + 240);
  await clickAt(pageSend, q.x, q.y);
  await sleep(350);
  d = await readDiagram(pageSend, host);
  const tc = d.nodes.filter((n) => !['fF', 'fa', 'fb'].includes(n.id));
  assert(tc.length === 1 && tc[0].parentId === 'fF', 'Diagram: a Shape tool click on the Frame body creates a child of the Frame', tc);

  // ---- A click outside every Frame stays at the root ----
  await evalExpr(pageSend, `${STORE}.getState().setToolMode('shape')`);
  await sleep(100);
  const out = await worldToClient(pageSend, 600, 480);
  await clickAt(pageSend, out.x, out.y);
  await sleep(350);
  d = await readDiagram(pageSend, host);
  const oc = d.nodes.filter((n) => !['fF', 'fa', 'fb'].includes(n.id) && n.id !== tc[0].id);
  assert(oc.length === 1 && oc[0].parentId === null, 'Diagram: a node created outside the Frame stays at the root', oc);
  console.log('  ✓ Objects created on an expanded Frame join it immediately (Page and Diagram), Undo removes them in one step');
}

// -------------------------------------------------------------------------------------------------
// Step 53: right-click context menu on Diagram inner objects (Page parity)
// -------------------------------------------------------------------------------------------------
/** Real hit point on a Diagram Frame's header bar (the only part of an expanded Frame that takes pointer events). */
const frameHeaderPoint = (pageSend, scope) =>
  rectOf(pageSend, `${scope}[data-testid='diagram-inner-frame-fF'] > div:first-child`);

async function rightClick(pageSend, x, y) {
  await clickAt(pageSend, x, y, 'right');
  await sleep(350);
}

/** The item must be the real hit target at its centre (painted above everything, incl. the Focus layer). */
async function clickMenuItem(pageSend, testId) {
  const r = await rectOf(pageSend, `[data-testid='${testId}']`);
  assert(r, `Menu item ${testId} must be offered`);
  const hit = await evalExpr(
    pageSend,
    `(() => { const e = document.elementFromPoint(${r.x}, ${r.y}); return Boolean(e && e.closest("[data-testid='${testId}']")); })()`
  );
  assert(hit, `Menu item ${testId} must be the topmost element at its centre (above the Focus layer)`);
  await clickAt(pageSend, r.x, r.y);
  await sleep(350);
}

export async function runStep53DiagramNodeContextMenu(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 53] Diagram inner-node context menu with Page parity: Page, Diagram Editing, Diagram Focus (#97)...');

  // ---- Page reference: right-click the Frame header -> Delete with Content ----
  const pf = await seedPageFrame(pageSend, 'Frame menu Page');
  const childId = await evalExpr(
    pageSend,
    `${STORE}.getState().addNode({ type: 'shape', parentId: ${JSON.stringify(pf.id)}, position: { x: 40, y: 120 }, width: 100, height: 50, data: { label: 'Kid' } })`
  );
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([])`);
  await sleep(300);
  const hdr = await rectOf(pageSend, `[data-testid='frame-node-${pf.id}'] [data-testid='frame-header-bar']`);
  assert(hdr, 'Page Frame header bar must render');
  await rightClick(pageSend, hdr.x, hdr.y);
  assert(await rectOf(pageSend, `[data-testid='context-delete-frame-with-content']`), 'Page reference: the Frame menu offers Delete with Content');
  await clickMenuItem(pageSend, 'context-delete-frame-with-content');
  let nodes = await pageNodes(pageSend);
  assert(!nodes.some((n) => n.id === pf.id || n.id === childId), 'Page reference: Delete with Content removes the Frame and its child', nodes.map((n) => n.id));

  // ---- Diagram, Editing: Frame menu -> Delete with Content ----
  let { diagId } = await seedDiagramWithFrame(pageSend, 'Frame menu Diagram');
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}])`);
  await sleep(200);
  const fh = await frameHeaderPoint(pageSend, '');
  assert(fh, 'Diagram Frame header must render');
  await rightClick(pageSend, fh.x, fh.y);
  assert(await rectOf(pageSend, `[data-testid='diagram-node-context-menu']`), 'Diagram: right-click on a Frame opens the node menu');
  assert(!(await rectOf(pageSend, `[data-testid='canvas-context-menu']`)), 'Diagram: the Page menu does not open for the outer Diagram node');
  assert(await rectOf(pageSend, `[data-testid='context-delete-node']`), 'Diagram Frame menu offers Delete');
  await shot(pageSend, screenshotsDir, '53_diagram_frame_context_menu.png');
  await clickMenuItem(pageSend, 'context-delete-frame-with-content');
  let d = await readDiagram(pageSend, diagId);
  assert(d.nodes.length === 0, 'Diagram: Delete with Content removes the Frame and its descendants', d.nodes.map((n) => n.id));
  assert(!(await rectOf(pageSend, `[data-testid='diagram-node-context-menu']`)), 'Diagram: the menu closes after the action');

  // plain Delete on the Frame keeps its children (Page parity)
  ({ diagId } = await seedDiagramWithFrame(pageSend, 'Frame menu Diagram delete'));
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}])`);
  await sleep(200);
  const fh2 = await frameHeaderPoint(pageSend, '');
  await rightClick(pageSend, fh2.x, fh2.y);
  await clickMenuItem(pageSend, 'context-delete-node');
  d = await readDiagram(pageSend, diagId);
  assert(d.nodes.length === 2 && d.nodes.every((n) => n.parentId === null), 'Diagram: plain Delete keeps the Frame children, released to the root', d.nodes);

  // non-Frame object: no Delete with Content; Delete removes it; click outside closes
  ({ diagId } = await seedDiagramWithFrame(pageSend, 'Frame menu Diagram shape'));
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}])`);
  await sleep(200);
  const ar = await rectOf(pageSend, `[data-testid='diagram-inner-node-fa']`);
  await rightClick(pageSend, ar.x, ar.y);
  assert(await rectOf(pageSend, `[data-testid='diagram-node-context-menu']`), 'Diagram: right-click on a Shape opens the node menu');
  assert(!(await rectOf(pageSend, `[data-testid='context-delete-frame-with-content']`)), 'A Shape menu has no Delete with Content');
  const menu = await rectOf(pageSend, `[data-testid='diagram-node-context-menu'] > div`);
  await clickAt(pageSend, menu.left + menu.width + 80 > 1200 ? 20 : menu.left + menu.width + 80, 20);
  await sleep(250);
  assert(!(await rectOf(pageSend, `[data-testid='diagram-node-context-menu']`)), 'Clicking outside closes the menu');
  await rightClick(pageSend, ar.x, ar.y);
  await clickMenuItem(pageSend, 'context-delete-node');
  d = await readDiagram(pageSend, diagId);
  assert(!d.nodes.some((n) => n.id === 'fa') && d.nodes.some((n) => n.id === 'fF') && d.nodes.some((n) => n.id === 'fb'), 'Diagram: Delete removes only the Shape', d.nodes.map((n) => n.id));

  // ---- Diagram, Focus ----
  ({ diagId } = await seedDiagramWithFrame(pageSend, 'Frame menu Focus'));
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}])`);
  await sleep(200);
  const fb = await rectOf(pageSend, `[data-testid='diagram-focus-${diagId}']`);
  assert(fb, 'Focus button must render');
  await clickAt(pageSend, fb.x, fb.y);
  await sleep(900);
  const MODAL = `[data-testid='focus-diagram-modal']`;
  assert(await rectOf(pageSend, MODAL), 'Focus modal must open');
  const fit = await rectOf(pageSend, `[data-testid='focus-diagram-fit']`);
  await clickAt(pageSend, fit.x, fit.y);
  await sleep(500);
  const ff = await frameHeaderPoint(pageSend, `${MODAL} `);
  assert(ff, 'Focus: the Frame header must render');
  await rightClick(pageSend, ff.x, ff.y);
  assert(await rectOf(pageSend, `[data-testid='diagram-node-context-menu']`), 'Focus: right-click on a Frame opens the node menu');
  await shot(pageSend, screenshotsDir, '53_focus_frame_context_menu.png');
  await clickMenuItem(pageSend, 'context-delete-frame-with-content');
  d = await readDiagram(pageSend, diagId);
  assert(d.nodes.length === 0, 'Focus: Delete with Content removes the Frame and its descendants', d.nodes.map((n) => n.id));
  assert(!(await rectOf(pageSend, `[data-testid='diagram-node-context-menu']`)), 'Focus: the menu closes after the action');
  const done = await rectOf(pageSend, `[data-testid='focus-diagram-done']`);
  await clickAt(pageSend, done.x, done.y);
  await sleep(500);
  console.log('  ✓ Diagram inner objects have the Page node menu (Delete, Delete with Content, ...) in Editing and Focus; closes properly');
}

export async function runDiagramFrameCreateMenuSuite(pageSend, screenshotsDir) {
  await runStep52CreateOnFrame(pageSend, screenshotsDir);
  await runStep53DiagramNodeContextMenu(pageSend, screenshotsDir);
}
