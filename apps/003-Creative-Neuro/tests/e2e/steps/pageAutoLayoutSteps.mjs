/**
 * Real-Chrome CDP E2E: Page Auto Layout integrated Header control + persistent settings (#115).
 * Real CDP mouse input only (rules.md 9.1: no JS .click() / dispatchEvent) for every control the user touches:
 *  - the Header shows ONE integrated control labelled "Auto Layout" (old Auto-ELK / TB-LR select / Line Jump button gone)
 *  - Pop-out Menu: Connector (Line) rewrites the Page's connectors, Continuous checkbox lays out at once
 *  - Continuous: adding + connecting a node relays out in ONE Undo step (real click on Undo)
 *  - MindMap -> Page paste defers to the Page when Continuous is on
 *  - settings persist across a real reload
 * Fixture seeding and the Layout Direction <select> (a native popup CDP mouse cannot drive) use the store / the
 * same value-setter the Diagram suites use.
 */
import fs from 'node:fs';
import path from 'node:path';
import { sleep, evalExpr, clickAt, waitForExpr, storedProjectExpr, reloadAndWait } from './cdpHelpers.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';

function assert(cond, message, detail) {
  if (!cond) throw new Error(`${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
}

/** A real CDP mouse click at the centre of the element matching `selector`. */
export async function realClickSelector(pageSend, selector) {
  const p = await evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
  );
  assert(p, `Element not found: ${selector}`);
  await clickAt(pageSend, p.x, p.y);
  await sleep(300);
}

async function shot(pageSend, screenshotsDir, name) {
  if (!screenshotsDir) return;
  const ss = await pageSend('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(screenshotsDir, name), Buffer.from(ss.result.data, 'base64'));
}

export async function runStep60PageAutoLayout(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 60] Verifying Page Auto Layout integrated control + persistence (#115)...');

  const ids = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed(); s.setThemeMode('light');
      const pid = s.addPage('Page Auto Layout E2E'); s.setActivePage(pid);
      await sleep(200);
      const st = ${STORE}.getState();
      const a = st.addNode({ type: 'shape', position: { x: 420, y: 380 }, data: { label: 'A' } });
      const b = st.addNode({ type: 'shape', position: { x: 140, y: 620 }, data: { label: 'B' } });
      st.addEdge({ source: a, target: b });
      st.setSelectedNodes([]);
      await sleep(250);
      return { pid, a, b };
    })()`
  );
  assert(ids?.pid, 'Failed to seed Page Auto Layout fixtures', ids);
  const { pid, a, b } = ids;
  const page = () => evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); const p = s.pages[${JSON.stringify(pid)}];
    return { dir: p.layoutDirection ?? null, cont: p.continuousLayout ?? null, routing: p.connectorRouting ?? null, lineJump: p.lineJump ?? null,
      pos: Object.fromEntries(p.nodeIds.map((id) => [id, s.nodes[id].position])), nodeCount: p.nodeIds.length,
      edgeTypes: p.edgeIds.map((id) => s.edges[id].type) }; })()`);

  // 1. One integrated control, labelled "Auto Layout"; the three old Header controls are gone
  const header = await evalExpr(
    pageSend,
    `(() => { const h = document.querySelector("[data-testid='workspace-header']");
      return { text: document.querySelector("[data-testid='auto-layout-btn']")?.textContent ?? null,
        oldElk: Boolean(h.querySelector("[data-testid='auto-elk-layout-btn']")),
        oldDir: Boolean(h.querySelector("[data-testid='elk-direction-select']")),
        oldJump: Boolean(h.querySelector("[data-testid='page-line-jump-toggle']")),
        hasElkText: /Auto-ELK/.test(h.textContent) }; })()`
  );
  assert(header.text && header.text.includes('Auto Layout'), 'Header shows the Auto Layout button', header);
  assert(!header.oldElk && !header.oldDir && !header.oldJump && !header.hasElkText, 'Old Auto-ELK / direction / Line Jump controls removed', header);

  // 2. One-shot Auto Layout (real click) uses the Page's persisted TB direction
  await realClickSelector(pageSend, "[data-testid='auto-layout-btn']");
  let r = await page();
  assert(r.pos[b].y > r.pos[a].y && r.pos[a].x === r.pos[b].x, 'Auto Layout stacks the chain top to bottom', r);
  await shot(pageSend, screenshotsDir, '60_page_auto_layout_tb.png');

  // 3. Pop-out Menu: real click opens it; Connector "Line" rewrites the Page connectors
  await realClickSelector(pageSend, "[data-testid='auto-layout-menu-btn']");
  const menu = await evalExpr(
    pageSend,
    `(() => { const m = document.querySelector("[data-testid='page-auto-layout-popover']");
      return { open: Boolean(m), has: ['focus-diagram-direction','focus-diagram-spacing','focus-diagram-edge-routing','diagram-floating-layout','focus-diagram-line-jump-toggle','focus-diagram-continuous-checkbox'].filter((t) => m?.querySelector("[data-testid='" + t + "']")) }; })()`
  );
  assert(menu.open && menu.has.length === 6, 'Pop-out Menu shows all six settings', menu);
  await realClickSelector(pageSend, "[data-testid='focus-routing-straight']");
  r = await page();
  assert(r.routing === 'straight' && r.edgeTypes.every((t) => t === 'straight'), 'Connector Line applies to Page edges', r);

  // 4. Direction (native <select>: value setter + change, as the Diagram suites do), then Continuous via real click
  await evalExpr(
    pageSend,
    `(() => { const el = document.querySelector("[data-testid='focus-diagram-direction']");
      Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(el, 'LR');
      el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`
  );
  await sleep(200);
  r = await page();
  assert(r.dir === 'LR' && r.cont !== true, 'Direction LR stored; Continuous still off, nothing relaid out yet', r);
  await realClickSelector(pageSend, "[data-testid='focus-diagram-continuous-checkbox']");
  r = await page();
  assert(r.cont === true && r.pos[b].x > r.pos[a].x && r.pos[b].y === r.pos[a].y, 'Continuous ON lays out left to right at once', r);
  const lit = await evalExpr(pageSend, `document.querySelector("[data-testid='auto-layout-btn']").getAttribute('data-auto-layout-active')`);
  assert(lit === 'true', 'Auto Layout button stays highlighted while Continuous is on', lit);
  await shot(pageSend, screenshotsDir, '60_page_continuous_lr_menu.png');

  // 5. Continuous: add + connect a node = relayout in ONE real Undo click
  await realClickSelector(pageSend, "[data-testid='workspace-header']"); // closes the popover (outside mousedown)
  const before = await page();
  const added = await evalExpr(
    pageSend,
    `(() => { const st = ${STORE}.getState();
      const r = st.addConnectedNode({ type: 'shape', position: { x: 5, y: 5 }, data: { label: 'C' } }, { source: ${JSON.stringify(b)}, target: '' });
      return r.nodeId; })()`
  );
  await sleep(250);
  r = await page();
  assert(r.pos[added].x > r.pos[b].x, 'New connected node is laid out after B (LR)', r);
  assert(r.nodeCount === before.nodeCount + 1, 'Node added', r);
  await realClickSelector(pageSend, "[data-testid='undo-btn']");
  r = await page();
  assert(r.nodeCount === before.nodeCount, 'ONE Undo click removes the node and its relayout', r);
  assert(JSON.stringify(r.pos[a]) === JSON.stringify(before.pos[a]) && JSON.stringify(r.pos[b]) === JSON.stringify(before.pos[b]),
    'Undo restores the earlier positions', { before, after: r });

  // 6. MindMap -> Page paste defers to the Page (Continuous on, LR): children land to the right of the root
  const pasted = await evalExpr(
    pageSend,
    `(() => { const st = ${STORE}.getState();
      const n = (id, x, y) => ({ id, type: 'shape', position: { x, y }, width: 120, height: 40, data: { label: id } });
      const br = (id, source, target) => ({ id, source, target, type: 'bezier', data: { edgeKind: 'branch', routingType: 'bezier' } });
      const clip = { kind: 'creative-neuro/nodes', version: 1, origin: 'mindmap', defaultLayout: 'top-to-bottom', copiedAt: 1,
        nodes: [n('mr', 0, 0), n('m1', 0, 300), n('m2', 200, 300)], edges: [br('me1', 'mr', 'm1'), br('me2', 'mr', 'm2')] };
      const out = st.pasteNodeClip({ kind: 'page' }, clip, { x: 700, y: 500 });
      const s = ${STORE}.getState();
      const byLabel = (l) => s.pages[${JSON.stringify(pid)}].nodeIds.map((i) => s.nodes[i]).find((x) => x.data.label === l);
      return { count: out?.pastedCount, root: byLabel('mr').position, c1: byLabel('m1').position, c2: byLabel('m2').position }; })()`
  );
  assert(pasted.count === 3, 'MindMap objects pasted', pasted);
  assert(pasted.c1.x > pasted.root.x && pasted.c2.x > pasted.root.x, 'Continuous Page (LR) decides placement: children right of the root, not the MindMap (top-to-bottom) layout', pasted);

  // 7. Persistence: settings survive a real reload. Wait for auto-save to store them and for the
  // reloaded app, instead of fixed 1.5s / 2.5s sleeps (#212).
  await waitForExpr(pageSend, `(async () => {
      const p = (await ${storedProjectExpr})?.pages?.[${JSON.stringify(pid)}];
      return p?.layoutDirection === 'LR' && p?.continuousLayout === true && p?.connectorRouting === 'straight';
    })()`, 'auto-save of the page settings', 15000);
  await reloadAndWait(pageSend, `Boolean(${STORE}.getState().pages[${JSON.stringify(pid)}])`, 'the page after reload');
  const restored = await evalExpr(
    pageSend,
    `(() => { const s = ${STORE}.getState(); const p = s.pages[${JSON.stringify(pid)}];
      return p ? { dir: p.layoutDirection, cont: p.continuousLayout, routing: p.connectorRouting } : null; })()`
  );
  assert(restored && restored.dir === 'LR' && restored.cont === true && restored.routing === 'straight',
    'Direction / Continuous / Connector persist after reload', restored);

  console.log('  ✓ Page Auto Layout: integrated control, Pop-out Menu settings, Continuous + one-Undo, MindMap paste deferral, persistence');
}
