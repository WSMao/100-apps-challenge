/**
 * Real-Chrome CDP E2E for PR #88 round 6 todos (#89, #85). Real CDP input only (rules.md 9.1):
 *  - #89 A: a selected Connector's endpoint circle is drawn ABOVE its end nodes (full circle: sampled
 *           from a real browser screenshot, plus an elementFromPoint hit-test), in Page, Diagram and
 *           MindMap, even when the endpoint sits exactly on the node border / near its corner.
 *  - #89 B: while a Connector is selected its two end nodes expose no resize handles, so dragging
 *           the endpoint (placed at a corner / an edge) retargets the connector and never resizes.
 *  - #85 C: `?wheelDebug=1` shows a wheel inspector overlay that reports a real CDP wheel
 *           (deltas, mode, modifiers, target, handling layer); without the param nothing is rendered.
 */
import fs from 'node:fs';
import path from 'node:path';
import { sleep, evalExpr, waitForExpr, clickAt } from './cdpHelpers.mjs';
import { decodePng, encodeCropPng, isCyan } from './pngPixels.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const MOD = { shift: 8, ctrl: 2, meta: 4 };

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

const wheel = async (pageSend, x, y, { dx = 0, dy = 0, modifiers = 0 }) => {
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(x), y: Math.round(y), deltaX: dx, deltaY: dy, modifiers });
  await sleep(120);
};

async function rectOf(pageSend, selector) {
  return evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; })()`
  );
}

async function freshPage(pageSend, title) {
  await evalExpr(
    pageSend,
    `(() => { const st = ${STORE}.getState(); const id = st.addPage(${JSON.stringify(title)}); st.setActivePage(id);
      st.setViewport(id, { x: 0, y: 0, zoom: 1 }); st.setSelectedNodes([]); st.setSelectedEdges([]); })()`
  );
  // Wait until the previous page is gone from the screen: with a fixed 300ms its Mermaid editor was
  // sometimes still under the pointer and took the next wheel (#212).
  await waitForExpr(pageSend, `document.querySelectorAll('.react-flow__node').length === 0`, 'the new empty page', 8000);
  await sleep(100);
}

/**
 * Pixel check on a REAL browser screenshot: the whole ring (stroke centre line) of the endpoint circle
 * must be connector-cyan. A node painted over half of it turns half of the samples white / grey.
 * Also writes an 8x zoomed crop so the result can be looked at.
 */
async function assertFullCircle(pageSend, screenshotsDir, appRoot, label, cx, cy, radius) {
  const ss = await pageSend('Page.captureScreenshot', { format: 'png' });
  const img = decodePng(Buffer.from(ss.result.data, 'base64'));
  const SAMPLES = 24;
  let cyan = 0;
  const misses = [];
  for (let i = 0; i < SAMPLES; i++) {
    const a = (i / SAMPLES) * Math.PI * 2;
    const x = Math.round(cx + Math.cos(a) * radius);
    const y = Math.round(cy + Math.sin(a) * radius);
    // Tolerate 1px of sub-pixel jitter: any cyan pixel within the 3x3 neighbourhood counts.
    let ok = false;
    for (let dy = -1; dy <= 1 && !ok; dy++) for (let dx = -1; dx <= 1 && !ok; dx++) ok = isCyan(img.at(x + dx, y + dy));
    if (ok) cyan++;
    else misses.push([x, y, img.at(x, y)]);
  }
  const file = path.join(screenshotsDir, `e2e-step38-endpoint-${label}.png`);
  fs.writeFileSync(file, encodeCropPng(img, Math.round(cx) - 24, Math.round(cy) - 18, 48, 36, 8));
  console.log(`    real-browser crop (8x) of the endpoint: ${path.relative(appRoot, file)}; ring samples cyan ${cyan}/${SAMPLES}`);
  assert(cyan >= SAMPLES - 2, `[${label}] endpoint circle must be fully visible (ring samples cyan ${cyan}/${SAMPLES})`, misses.slice(0, 6));
}

/**
 * Shared #89 scenario for one connector. `cfg`:
 *  edgeId, label, endpoint(which) -> selector, ringOffset (circle stroke radius from rect), prefixes
 *  for node element / resize handles, ends: { source: nodeId, target: nodeId }, nodeSel(id), resizeSel,
 *  corner(which, rect) -> point near which the endpoint is dragged first.
 */
async function endpointScenario(pageSend, screenshotsDir, appRoot, cfg) {
  const { label, edgeId } = cfg;
  for (const which of ['source', 'target']) {
    const sel = cfg.endpoint(which);
    const tag = `${label}-${which}`;
    const start = await rectOf(pageSend, sel);
    assert(start, `[${tag}] endpoint handle must render for the selected Connector`);

    // Park the endpoint right at the end node's corner (real drag), i.e. exactly where node resize
    // handles / node paint used to cover it.
    const nodeR = await rectOf(pageSend, cfg.nodeSel(cfg.ends[which]));
    const corner = cfg.corner(which, nodeR);
    await realDrag(pageSend, { x: start.cx, y: start.cy }, corner);
    const parked = await rectOf(pageSend, sel);
    assert(parked, `[${tag}] endpoint must still render after the first drag`);
    assert(Math.hypot(parked.cx - corner.x, parked.cy - corner.y) < 28, `[${tag}] endpoint must follow the drag to the corner`, { parked, corner });

    // Hover onto the endpoint like a user about to grab it, then hit-test it.
    await mouseMove(pageSend, parked.cx - 20, parked.cy - 20);
    await mouseMove(pageSend, parked.cx, parked.cy);
    await sleep(250);
    const hit = await evalExpr(
      pageSend,
      `(() => { const e = document.elementFromPoint(${parked.cx}, ${parked.cy}); return e ? (e.getAttribute('data-testid') || e.tagName) : null; })()`
    );
    assert(hit === sel.match(/data-testid="([^"]+)"/)[1], `[${tag}] elementFromPoint at the endpoint must return the endpoint handle`, hit);

    // Both end nodes expose no resize handle while this Connector is selected.
    for (const end of ['source', 'target']) {
      const n = await evalExpr(
        pageSend,
        `document.querySelector(${JSON.stringify(cfg.nodeSel(cfg.ends[end]))})?.querySelectorAll(${JSON.stringify(cfg.resizeSel)}).length ?? -1`
      );
      assert(n === 0, `[${tag}] end node (${end}) must expose no resize handles while the Connector is selected`, n);
    }

    await assertFullCircle(pageSend, screenshotsDir, appRoot, tag, parked.cx, parked.cy, cfg.ring(parked));

    // Drag the endpoint along the border: it retargets, nothing resizes.
    const before = {
      src: await rectOf(pageSend, cfg.nodeSel(cfg.ends.source)),
      tgt: await rectOf(pageSend, cfg.nodeSel(cfg.ends.target)),
    };
    const dest = cfg.slide(which, nodeR);
    await realDrag(pageSend, { x: parked.cx, y: parked.cy }, dest);
    const moved = await rectOf(pageSend, sel);
    const after = {
      src: await rectOf(pageSend, cfg.nodeSel(cfg.ends.source)),
      tgt: await rectOf(pageSend, cfg.nodeSel(cfg.ends.target)),
    };
    assert(moved && Math.hypot(moved.cx - parked.cx, moved.cy - parked.cy) > 5, `[${tag}] dragging the endpoint must retarget it along the border`, { parked, moved });
    for (const k of ['src', 'tgt']) {
      assert(
        Math.abs(before[k].w - after[k].w) < 0.5 && Math.abs(before[k].h - after[k].h) < 0.5 && Math.abs(before[k].l - after[k].l) < 0.5 && Math.abs(before[k].t - after[k].t) < 0.5,
        `[${tag}] dragging the endpoint must not resize or move the end node (${k})`,
        { before: before[k], after: after[k] }
      );
    }
    assert(await cfg.edgeAlive(edgeId), `[${tag}] the connector must still exist (retargeted, not recreated)`);
    console.log(`    ✓ ${tag}: endpoint above the node (hit-test + full ring), no resize handles, drag retargets without resizing`);
  }
}

// ---------------------------------------------------------------------------------------------
// A + B. Page, Diagram, MindMap
// ---------------------------------------------------------------------------------------------
export async function stepPage(pageSend, screenshotsDir, appRoot) {
  console.log('  [38-A/B] Page: endpoint above node, end-node resize handles disabled');
  await freshPage(pageSend, 'Step38 page');
  const { edgeId, n1, n2, n3 } = await evalExpr(
    pageSend,
    `(async () => {
      const s = () => ${STORE}.getState();
      const n1 = s().addNode({ type: 'shape', position: { x: 150, y: 90 }, width: 140, height: 80, data: { label: 'S', shapeType: 'rectangle' } });
      const n2 = s().addNode({ type: 'shape', position: { x: 650, y: 330 }, width: 140, height: 80, data: { label: 'T', shapeType: 'rectangle' } });
      const n3 = s().addNode({ type: 'shape', position: { x: 150, y: 400 }, width: 140, height: 80, data: { label: 'O', shapeType: 'rectangle' } });
      const edgeId = s().addEdge({ source: n1, target: n2, sourceHandle: 'right', targetHandle: 'left', data: { routingType: 'straight' } });
      s().setSelectedNodes([]); s().setSelectedEdges([edgeId]);
      await new Promise((r) => setTimeout(r, 600));
      return { edgeId, n1, n2, n3 };
    })()`
  );
  const nodeSel = (id) => `.react-flow__node[data-id='${id}']`;
  await endpointScenario(pageSend, screenshotsDir, appRoot, {
    label: 'page',
    edgeId,
    ends: { source: n1, target: n2 },
    endpoint: (w) => `[data-testid="edge-endpoint-${w}-${edgeId}"]`,
    nodeSel,
    resizeSel: '[data-testid^="shape-resize-"]',
    ring: (r) => r.w / 2 - 1,
    corner: (w, r) => (w === 'source' ? { x: r.r + 2, y: r.t - 2 } : { x: r.l - 2, y: r.b + 2 }),
    slide: (w, r) => (w === 'source' ? { x: r.r + 4, y: r.t + r.h * 0.6 } : { x: r.l - 4, y: r.t + r.h * 0.4 }),
    edgeAlive: async (id) => evalExpr(pageSend, `Boolean(${STORE}.getState().edges[${JSON.stringify(id)}])`),
  });

  // An unrelated selected node keeps its resize handles (only the connector's end nodes lose them).
  await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); s.setSelectedNodes([${JSON.stringify(n3)}]); s.setSelectedEdges([${JSON.stringify(edgeId)}]); })()`);
  await sleep(300);
  const counts = await evalExpr(
    pageSend,
    `(() => { const c = (id) => document.querySelector(".react-flow__node[data-id='" + id + "']")?.querySelectorAll('[data-testid^="shape-resize-"]').length ?? -1;
      return { n1: c(${JSON.stringify(n1)}), n2: c(${JSON.stringify(n2)}), n3: c(${JSON.stringify(n3)}) }; })()`
  );
  assert(counts.n1 === 0 && counts.n2 === 0 && counts.n3 > 0, 'Only the connector end nodes lose resize handles; an unrelated node keeps them', counts);
  // Deselect the connector: the end nodes get their handles back.
  await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); s.setSelectedEdges([]); s.setSelectedNodes([${JSON.stringify(n1)}]); })()`);
  await sleep(300);
  const back = await evalExpr(pageSend, `document.querySelector(".react-flow__node[data-id='${n1}']").querySelectorAll('[data-testid^="shape-resize-"]').length`);
  assert(back > 0, 'Resize handles return once the Connector is no longer selected', back);
  console.log('    ✓ Page: unrelated node keeps handles, end nodes regain them after deselecting the connector');
}

export async function stepDiagram(pageSend, screenshotsDir, appRoot) {
  console.log('  [38-A/B] Diagram (inner connector): endpoint above node, end-node resize handles disabled');
  await freshPage(pageSend, 'Step38 diagram');
  const { diagId, a, b, eid } = await evalExpr(
    pageSend,
    `(async () => { const s = () => ${STORE}.getState();
      const diagId = s().addNode({ type: 'diagram', position: { x: 80, y: 60 }, width: 760, height: 460, locked: false, data: { label: 'D', title: 'D', locked: false } });
      const a = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 60, y: 60 }, data: { label: 'A', shapeType: 'rectangle' } });
      const b = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 420, y: 250 }, data: { label: 'B', shapeType: 'rectangle' } });
      const eid = s().addDiagramInnerEdge(diagId, { source: a, target: b });
      s().setDiagramViewport(diagId, { x: 0, y: 0, zoom: 1 });
      s().setDiagramMode(diagId, 'editing');
      s().setActiveDiagramSelection({ diagramPath: [diagId], nodeIds: [], edgeIds: [eid], editingItemId: null });
      await new Promise((r) => setTimeout(r, 700)); return { diagId, a, b, eid }; })()`
  );
  await endpointScenario(pageSend, screenshotsDir, appRoot, {
    label: 'diagram',
    edgeId: eid,
    ends: { source: a, target: b },
    endpoint: (w) => `[data-testid="mindmap-edge-endpoint-${w}-${eid}"]`,
    nodeSel: (id) => `[data-testid='diagram-inner-node-${id}']`,
    resizeSel: '[data-testid^="diagram-inner-resize-"]',
    ring: (r) => r.w / 2,
    corner: (w, r) => (w === 'source' ? { x: r.r + 1, y: r.t + 1 } : { x: r.l - 1, y: r.b - 1 }),
    slide: (w, r) => (w === 'source' ? { x: r.r + 1, y: r.t + r.h * 0.6 } : { x: r.l - 1, y: r.t + r.h * 0.4 }),
    edgeAlive: async () => Boolean(await rectOf(pageSend, `[data-testid="mindmap-edge-endpoint-source-${eid}"]`)),
  });
  void diagId;
}

export async function stepMindMap(pageSend, screenshotsDir, appRoot) {
  console.log('  [38-A/B] MindMap (inner connector): endpoint above node, end-node resize handles disabled');
  await freshPage(pageSend, 'Step38 mindmap');
  await evalExpr(pageSend, `${STORE}.getState().setToolMode('mindmap')`);
  await clickAt(pageSend, 260, 140);
  await sleep(500);
  const { mmId, a, b, eid } = await evalExpr(
    pageSend,
    `(async () => { const s = ${STORE}.getState();
      const ids = s.pages[s.activePageId]?.nodeIds || [];
      const mm = ids.map((id) => s.nodes[id]).find((n) => n?.type === 'mindmap');
      if (!mm) return null;
      const a = s.addMindMapInnerNode([mm.id], { position: { x: 30, y: 190 }, label: 'Left' });
      const b = s.addMindMapInnerNode([mm.id], { position: { x: 330, y: 200 }, label: 'Right' });
      const eid = s.addMindMapConnector([mm.id], { source: a, target: b });
      ${STORE}.getState().setActiveMindMapSelection({ mindmapPath: [mm.id], nodeIds: [], edgeIds: [eid], summaryIds: [], boundaryIds: [], editingItemId: null });
      await new Promise((r) => setTimeout(r, 700)); return { mmId: mm.id, a, b, eid }; })()`
  );
  assert(mmId && eid, 'MindMap fixture must be created', { mmId, eid });
  await endpointScenario(pageSend, screenshotsDir, appRoot, {
    label: 'mindmap',
    edgeId: eid,
    ends: { source: a, target: b },
    endpoint: (w) => `[data-testid="mindmap-edge-endpoint-${w}-${eid}"]`,
    nodeSel: (id) => `[data-testid='mindmap-inner-node-${id}']`,
    resizeSel: '[data-testid^="mindmap-inner-resize-"]',
    ring: (r) => r.w / 2,
    corner: (w, r) => (w === 'source' ? { x: r.r + 1, y: r.b - 1 } : { x: r.l - 1, y: r.t + 1 }),
    slide: (w, r) => (w === 'source' ? { x: r.r + 1, y: r.t + r.h * 0.6 } : { x: r.l - 1, y: r.t + r.h * 0.4 }),
    edgeAlive: async () => Boolean(await rectOf(pageSend, `[data-testid="mindmap-edge-endpoint-source-${eid}"]`)),
  });
}

// ---------------------------------------------------------------------------------------------
// C. ?wheelDebug=1 inspector
// ---------------------------------------------------------------------------------------------
async function waitForApp(pageSend) {
  for (let i = 0; i < 40; i++) {
    await sleep(200);
    // The page is still navigating at first: evaluating may fail until the new document exists.
    const count = await evalExpr(pageSend, `document.querySelectorAll('.react-flow__node').length`).catch(() => 0);
    if (count > 0) return;
  }
  throw new Error('App did not render after navigation');
}

export async function stepWheelDebug(pageSend, appRoot, distHtmlPath) {
  console.log('  [38-C] ?wheelDebug=1 inspector reports real CDP wheel events');
  // Default off: plain URL renders nothing and costs nothing.
  const offDom = await evalExpr(pageSend, `Boolean(document.querySelector("[data-testid='wheel-debug']"))`);
  assert(offDom === false, 'Without ?wheelDebug=1 the inspector must not exist');
  const plainUrl = await evalExpr(pageSend, `location.href`);

  await pageSend('Page.navigate', { url: `file://${distHtmlPath}?wheelDebug=1` });
  await waitForApp(pageSend);
  const exists = await rectOf(pageSend, "[data-testid='wheel-debug']");
  assert(exists, 'With ?wheelDebug=1 the inspector overlay (data-testid=wheel-debug) must render');
  // Hit-test: the overlay never intercepts the pointer.
  const pe = await evalExpr(pageSend, `getComputedStyle(document.querySelector("[data-testid='wheel-debug']")).pointerEvents`);
  assert(pe === 'none', 'Inspector overlay must not intercept pointer events', pe);

  const text = async () => evalExpr(pageSend, `document.querySelector("[data-testid='wheel-debug']").textContent`);
  const consumer = async () => evalExpr(pageSend, `document.querySelector("[data-testid='wheel-debug']").getAttribute('data-consumer')`);

  // Canvas side wheel -> canvas
  await freshPage(pageSend, 'Step38 wheel');
  await mouseMove(pageSend, 900, 500);
  await wheel(pageSend, 900, 500, { dx: -120, dy: 0 });
  await sleep(200);
  let t = await text();
  assert(/deltaX: -120/.test(t) && /deltaY: 0\b/.test(t) && /deltaMode: 0/.test(t), 'overlay must show the real deltas of the canvas wheel', t);
  assert(/handled by: canvas/.test(t) && /defaultPrevented: true/.test(t), 'overlay must say the canvas consumed the side wheel', t);
  assert(/target: /.test(t) && !/target: \(none\)/.test(t), 'overlay must name the target', t);

  // Modifiers are reported
  await wheel(pageSend, 900, 500, { dy: -40, modifiers: MOD.shift | MOD.ctrl });
  await sleep(200);
  t = await text();
  assert(/shift: true/.test(t) && /ctrl: true/.test(t) && /meta: false/.test(t) && /deltaY: -40/.test(t), 'overlay must report modifier keys', t);
  await wheel(pageSend, 900, 500, { dy: 40, modifiers: MOD.ctrl }); // undo the zoom a bit

  // Over the header (no handler) -> none
  await mouseMove(pageSend, 640, 28);
  await wheel(pageSend, 1180, 28, { dx: 30, dy: 0 });
  await sleep(200);
  t = await text();
  assert(/handled by: none/.test(t) && (await consumer()) === 'none', 'a wheel over the header has no handler -> none', t);

  // Mermaid editor side wheel -> editor
  const { diagId } = await evalExpr(
    pageSend,
    `(async () => { const s = () => ${STORE}.getState();
      const diagId = s().addNode({ type: 'diagram', position: { x: 80, y: 60 }, width: 640, height: 420, locked: false, data: { label: 'W', title: 'W', locked: false } });
      const a = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 40, y: 30 }, data: { label: 'A', shapeType: 'rectangle' } });
      const b = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 440, y: 230 }, data: { label: 'B', shapeType: 'rectangle' } });
      s().addDiagramInnerEdge(diagId, { source: a, target: b });
      s().setDiagramMode(diagId, 'editing'); s().setDiagramMermaidPanelOpen(diagId, true);
      s().setDiagramMermaidCode(diagId, 'flowchart TB\\n  rec_9["' + 'long-'.repeat(150) + '"]');
      await new Promise((r) => setTimeout(r, 900)); return { diagId }; })()`
  );
  const sc = await rectOf(pageSend, `[data-testid='diagram-node-${diagId}'] [data-testid='diagram-mermaid-panel-${diagId}'] .cm-scroller`);
  assert(sc, 'Mermaid editor must render');
  await mouseMove(pageSend, sc.cx - 30, sc.cy);
  await mouseMove(pageSend, sc.cx, sc.cy);
  await wheel(pageSend, sc.cx, sc.cy, { dx: 120, dy: 6 });
  await sleep(200);
  t = await text();
  assert(/deltaX: 120/.test(t) && /deltaY: 6/.test(t), 'overlay must show deltaX 120 / deltaY 6 of the editor wheel', t);
  assert(/handled by: editor/.test(t) && /defaultPrevented: true/.test(t), 'overlay must say the editor listener consumed it', t);
  const sl = await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-mermaid-panel-${diagId}'] .cm-scroller").scrollLeft`);
  assert(sl > 0, 'the editor really scrolled horizontally', sl);
  // Plain vertical wheel over the editor of a one-line, horizontally overflowing document: horizontal-only content region.
  const sl0 = sl;
  await wheel(pageSend, sc.cx, sc.cy, { dy: 100 });
  await sleep(200);
  const sl1 = await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-mermaid-panel-${diagId}'] .cm-scroller").scrollLeft`);
  t = await text();
  assert(sl1 > sl0 && /handled by: editor/.test(t), 'plain deltaY over a horizontal-only editor scrolls it sideways', { sl0, sl1, t });
  console.log('    ✓ overlay reports canvas / editor / none for real CDP wheels, modifiers and deltas; plain deltaY on a horizontal-only editor scrolls sideways');

  // Back to the plain URL: the overlay is gone again.
  await pageSend('Page.navigate', { url: plainUrl });
  await waitForApp(pageSend);
  const goneDom = await evalExpr(pageSend, `Boolean(document.querySelector("[data-testid='wheel-debug']"))`);
  assert(goneDom === false, 'Without the param the inspector is absent again');
  void appRoot;
}

export async function runStep38Round6(pageSend, screenshotsDir, appRoot) {
  console.log('\n[E2E Step 38] Verifying PR #88 round 6 (#89 connector endpoint above nodes + end-node resize handles off)...');
  await stepPage(pageSend, screenshotsDir, appRoot);
  await stepDiagram(pageSend, screenshotsDir, appRoot);
  await stepMindMap(pageSend, screenshotsDir, appRoot);
  console.log('  ✓ Step 38 (A/B) passed');
}

/** Reloads the app with ?wheelDebug=1 (and back), so the runner calls it LAST: earlier / later steps keep their page state. */
export async function runStep38WheelDebug(pageSend, appRoot, distHtmlPath) {
  console.log('\n[E2E Step 38-C] Verifying #85 ?wheelDebug=1 wheel inspector...');
  await stepWheelDebug(pageSend, appRoot, distHtmlPath);
  console.log('  ✓ Step 38 (C) passed');
}
