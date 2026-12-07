/**
 * Real-Chrome CDP E2E for PR #88 feedback (todos on #84, #85, #89).
 *  - #85: Mermaid panel sync icons point toward their target (panel is on the right)
 *  - #85: side / horizontal wheel (CDP mouseWheel deltaX) scrolls the Mermaid editor, Page and Focus,
 *         without moving the canvas viewport
 *  - #89: Diagram Page and Focus show the same view (same visible world region), Page view restored on exit
 *  - #84: Auto Layout popover renders above the Focus modal and an option is clickable with a REAL mouse click
 */
import fs from 'node:fs';
import path from 'node:path';
import { sleep, evalExpr, clickAt } from './cdpHelpers.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';

function assert(cond, message, detail) {
  if (!cond) {
    throw new Error(`${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
  }
}

async function center(pageSend, selector) {
  const c = await evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`
  );
  assert(c, `Element not found: ${selector}`);
  return c;
}

async function screenshot(pageSend, screenshotsDir, appRoot, name) {
  const ss = await pageSend('Page.captureScreenshot', { format: 'png' });
  const file = path.join(screenshotsDir, name);
  fs.writeFileSync(file, Buffer.from(ss.result.data, 'base64'));
  console.log(`  ✓ Real browser screenshot: ${path.relative(appRoot, file)} (${fs.statSync(file).size} bytes)`);
}

/** World-space rectangle currently visible in the (first matching) Diagram viewport frame, measured from the real DOM. */
async function visibleWorld(pageSend, scope, a, b) {
  return evalExpr(
    pageSend,
    `(() => {
      const root = document.querySelector(${JSON.stringify(scope)});
      const frame = root.querySelector('[data-diagram-viewport="true"]').getBoundingClientRect();
      const ra = root.querySelector("[data-testid='diagram-inner-node-${a.id}']").getBoundingClientRect();
      const rb = root.querySelector("[data-testid='diagram-inner-node-${b.id}']").getBoundingClientRect();
      const sx = (rb.left - ra.left) / (${b.x} - ${a.x});
      const sy = (rb.top - ra.top) / (${b.y} - ${a.y});
      const left = ${a.x} - (ra.left - frame.left) / sx;
      const top = ${a.y} - (ra.top - frame.top) / sy;
      return { left, top, right: left + frame.width / sx, bottom: top + frame.height / sy, scale: sx };
    })()`
  );
}

const wheelOver = async (pageSend, x, y, deltaX, deltaY = 0) => {
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(x), y: Math.round(y), button: 'none', buttons: 0 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(x), y: Math.round(y), deltaX, deltaY, modifiers: 0 });
  await sleep(300);
};

export async function runStep36DiagramPr88Feedback(pageSend, screenshotsDir, appRoot) {
  console.log('\n[E2E Step 36] Verifying PR #88 feedback (#85 icons + side wheel, #89 Page/Focus same view, #84 popover above Focus)...');

  const setup = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const st = ${STORE}.getState();
      st.setThemeMode?.('light');
      const pageId = st.addPage('PR88 feedback E2E');
      st.setActivePage(pageId);
      st.setViewport({ x: 0, y: 0, zoom: 1 });
      const s = () => ${STORE}.getState();
      const diagId = s().addNode({
        type: 'diagram', position: { x: 80, y: 60 }, width: 640, height: 420, locked: false,
        data: { label: 'PR88', title: 'PR88', locked: false },
      });
      const a = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 40, y: 30 }, data: { label: 'A', shapeType: 'rectangle' } });
      const b = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 440, y: 230 }, data: { label: 'B', shapeType: 'rectangle' } });
      s().addDiagramInnerEdge(diagId, { source: a, target: b });
      s().setDiagramViewport(diagId, { x: 30, y: 20, zoom: 0.8 });
      s().setDiagramMode(diagId, 'editing');
      s().setDiagramMermaidPanelOpen(diagId, true);
      await sleep(600);
      return { diagId, a, b };
    })()`
  );
  const { diagId, a, b } = setup || {};
  assert(diagId && a && b, 'Step 36 setup failed', setup);
  const pageScope = `[data-testid='diagram-node-${diagId}']`;

  // ---- #85 sync icons ----
  const icons = await evalExpr(
    pageSend,
    `(() => {
      const cls = (id) => document.querySelector("[data-testid='" + id + "'] svg")?.getAttribute('class') || '';
      return { toCanvas: cls('diagram-mermaid-to-canvas'), toMermaid: cls('diagram-canvas-to-mermaid') };
    })()`
  );
  assert(icons.toCanvas.includes('lucide-arrow-left'), 'Mermaid -> Canvas must point left (toward the canvas)', icons);
  assert(icons.toMermaid.includes('lucide-arrow-right'), 'Canvas -> Mermaid must point right (toward the panel)', icons);
  console.log('  ✓ Sync icons point toward their target:', JSON.stringify(icons));

  // ---- #85 side wheel in the Page editor ----
  const longLine = 'flowchart TB\\n  rec_9["' + 'long-'.repeat(150) + '"]';
  await evalExpr(pageSend, `${STORE}.getState().setDiagramMermaidCode(${JSON.stringify(diagId)}, '${longLine}')`);
  await sleep(500);
  const scrollerSel = (scope) => `${scope} .cm-scroller`;
  const wheelCheck = async (scope, label) => {
    const t = await evalExpr(
      pageSend,
      `(() => { const sc = document.querySelector(${JSON.stringify(scrollerSel(scope))}); const r = sc.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, scrollWidth: sc.scrollWidth, clientWidth: sc.clientWidth, scrollLeft: sc.scrollLeft,
          vp: ${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram.viewport, pageVp: ${STORE}.getState().viewport }; })()`
    );
    assert(t.scrollWidth > t.clientWidth, `${label}: long line must overflow horizontally`, t);
    await wheelOver(pageSend, t.x, t.y, 200, 0);
    const after = await evalExpr(
      pageSend,
      `(() => ({ scrollLeft: document.querySelector(${JSON.stringify(scrollerSel(scope))}).scrollLeft,
        vp: ${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram.viewport, pageVp: ${STORE}.getState().viewport }))()`
    );
    assert(after.scrollLeft >= t.scrollLeft + 150, `${label}: side wheel (deltaX) must scroll the Mermaid editor`, { before: t.scrollLeft, after: after.scrollLeft });
    assert(JSON.stringify(after.pageVp) === JSON.stringify(t.pageVp), `${label}: Page canvas must not pan/zoom`, { before: t.pageVp, after: after.pageVp });
    assert(JSON.stringify(after.vp) === JSON.stringify(t.vp), `${label}: Diagram viewport must not pan/zoom`, { before: t.vp, after: after.vp });
    console.log(`  ✓ ${label}: side wheel scrolled editor ${t.scrollLeft} -> ${after.scrollLeft}, canvas untouched`);
  };
  await wheelCheck(`[data-testid='diagram-mermaid-panel-${diagId}']`, 'Page editor');

  // ---- #89 Page vs Focus same view ----
  const pageNode = { id: a, x: 40, y: 30 };
  const pageNodeB = { id: b, x: 440, y: 230 };
  const pageStoreVp = await evalExpr(pageSend, `${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram.viewport`);
  const pageView = await visibleWorld(pageSend, pageScope, pageNode, pageNodeB);
  await screenshot(pageSend, screenshotsDir, appRoot, 'e2e-step36-diagram-page.png');

  const focusBtn = await center(pageSend, `[data-testid='diagram-focus-${diagId}']`);
  await clickAt(pageSend, focusBtn.x, focusBtn.y);
  await sleep(700);
  assert(
    await evalExpr(pageSend, `Boolean(document.querySelector("[data-testid='focus-diagram-modal']"))`),
    'Real click on the Focus button must open the Focus modal'
  );
  const focusView = await visibleWorld(pageSend, `[data-testid='focus-diagram-modal']`, pageNode, pageNodeB);
  await screenshot(pageSend, screenshotsDir, appRoot, 'e2e-step36-diagram-focus.png');
  const tol = 2;
  const pcx = (pageView.left + pageView.right) / 2;
  const pcy = (pageView.top + pageView.bottom) / 2;
  const fcx = (focusView.left + focusView.right) / 2;
  const fcy = (focusView.top + focusView.bottom) / 2;
  assert(Math.abs(pcx - fcx) <= tol && Math.abs(pcy - fcy) <= tol, 'Focus must be centered on the same world point as Page', { pageView, focusView });
  assert(
    focusView.left <= pageView.left + tol && focusView.right >= pageView.right - tol &&
      focusView.top <= pageView.top + tol && focusView.bottom >= pageView.bottom - tol,
    'Focus must show at least the whole Page region', { pageView, focusView }
  );
  assert(focusView.scale > pageView.scale, 'Focus enlarges the same view (larger on-screen scale)', { pageView, focusView });
  console.log('  ✓ Page vs Focus visible world region:', JSON.stringify({ pageView, focusView }));

  // ---- #85 side wheel in the Focus editor ----
  if (!(await evalExpr(pageSend, `Boolean(document.querySelector("[data-testid='focus-diagram-modal'] [data-testid='diagram-mermaid-panel-${diagId}']"))`))) {
    const mm = await center(pageSend, `[data-testid='focus-diagram-modal'] [data-testid='diagram-focus-mermaid-toggle']`).catch(() => null);
    assert(mm, 'Focus must expose the Mermaid panel (open in doc)');
  }
  await wheelCheck(`[data-testid='focus-diagram-modal'] [data-testid='diagram-mermaid-panel-${diagId}']`, 'Focus editor');

  // ---- #84 Auto Layout popover above Focus, real clicks ----
  const menuBtn = await center(pageSend, `[data-testid='focus-diagram-auto-layout-menu-btn']`);
  await clickAt(pageSend, menuBtn.x, menuBtn.y);
  await sleep(300);
  const covered = await evalExpr(
    pageSend,
    `(() => {
      const pop = document.querySelector("[data-testid='diagram-auto-layout-popover']");
      if (!pop) return { open: false };
      const r = pop.getBoundingClientRect();
      const probe = (x, y) => { const el = document.elementFromPoint(x, y); return Boolean(el && pop.contains(el)); };
      return { open: true, top: probe(r.left + r.width / 2, r.top + 12), bottom: probe(r.left + r.width / 2, r.bottom - 12) };
    })()`
  );
  assert(covered.open && covered.top && covered.bottom, 'Auto Layout popover must render above the Focus modal (hit-test)', covered);
  await screenshot(pageSend, screenshotsDir, appRoot, 'e2e-step36-focus-autolayout-popover.png');
  const opt = await center(pageSend, `[data-testid='focus-routing-bezier']`);
  await clickAt(pageSend, opt.x, opt.y);
  await sleep(300);
  const routing = await evalExpr(pageSend, `${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram.connectorRouting`);
  assert(routing === 'bezier', 'Real click on a popover option inside Focus must apply it', routing);
  // Outside click still closes it
  await clickAt(pageSend, 300, 500);
  await sleep(300);
  assert(
    !(await evalExpr(pageSend, `Boolean(document.querySelector("[data-testid='diagram-auto-layout-popover']"))`)),
    'Outside click must still close the Auto Layout popover'
  );
  console.log('  ✓ Auto Layout popover above Focus: hit-test + real option click + outside-click close verified');

  // ---- #89 leaving Focus restores the Page view ----
  const done = await center(pageSend, `[data-testid='focus-diagram-done']`);
  await clickAt(pageSend, done.x, done.y);
  await sleep(600);
  const restored = await evalExpr(pageSend, `${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram.viewport`);
  assert(
    Math.abs(restored.x - pageStoreVp.x) < 0.5 && Math.abs(restored.y - pageStoreVp.y) < 0.5 && Math.abs(restored.zoom - pageStoreVp.zoom) < 0.001,
    'Leaving Focus must restore the Page view', { pageStoreVp, restored }
  );
  console.log('  ✓ Step 36 PR #88 feedback passed');
}
