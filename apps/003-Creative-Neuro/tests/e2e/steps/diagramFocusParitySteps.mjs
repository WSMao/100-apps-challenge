/**
 * Real-Chrome CDP E2E: Diagram Focus interaction parity (PRD section 9 story 7, Focus state).
 * Step 33 covers the Editing state (+ FAB / marquee / R,C,V / Connector adjustment in Focus). This adds,
 * INSIDE Diagram Focus and with real CDP input only (rules.md 9.1):
 *  a. keyboard parity: Tab child / Enter sibling / type-to-edit / Space append act inside the Diagram only
 *  b. double-click a Connector adds an attached text label
 *  c. the Focus node Floating Action Bar drag handle (drag by N px, stays at canvas coordinate after a pan)
 *  d. 4 corner + 4 edge Resize handles, 4 `+` handles, drag-resize, Line endpoint drag, T/I/L/F shortcuts
 */
import fs from 'node:fs';
import path from 'node:path';
import { sleep, evalExpr, clickAt, dblClickAt, dragMouse, dispatchKey } from './cdpHelpers.mjs';
import { barDragScenario, select } from './diagramRound7Steps.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const MODAL = `[data-testid='focus-diagram-modal']`;

function assert(cond, message, detail) {
  if (!cond) throw new Error(`${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
}

const KEYS = {
  Tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  Enter: { key: 'Enter', code: 'Enter', keyCode: 13 },
  Escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  Space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
};
const press = async (pageSend, name) => {
  await dispatchKey(pageSend, KEYS[name]);
  await sleep(160);
};
const typeChar = async (pageSend, ch) => {
  await dispatchKey(pageSend, { key: ch, code: `Key${ch.toUpperCase()}`, keyCode: ch.toUpperCase().charCodeAt(0), text: ch });
  await sleep(160);
};

const rectOf = (pageSend, selector) =>
  evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
  );

const readDoc = (pageSend, diagId) =>
  evalExpr(
    pageSend,
    `(() => { const s = ${STORE}.getState(); const d = s.nodes[${JSON.stringify(diagId)}].data.diagram;
      return { pageNodeCount: Object.keys(s.nodes).length,
        nodes: d.nodes.map((n) => ({ id: n.id, type: n.type, w: n.width, h: n.height, label: n.data?.label })),
        edges: d.edges.map((e) => ({ id: e.id, label: e.label })),
        selection: s.activeDiagramSelection && { nodeIds: s.activeDiagramSelection.nodeIds, edgeIds: s.activeDiagramSelection.edgeIds, editingItemId: s.activeDiagramSelection.editingItemId },
        focusedDiagramId: s.focusedDiagramId, toolMode: s.toolMode }; })()`
  );
const byId = (doc, id) => doc.nodes.find((n) => n.id === id);

async function screenshot(pageSend, screenshotsDir, appRoot, name) {
  const ss = await pageSend('Page.captureScreenshot', { format: 'png' });
  const file = path.join(screenshotsDir, name);
  fs.writeFileSync(file, Buffer.from(ss.result.data, 'base64'));
  console.log(`  ✓ Captured real browser screenshot: ${path.relative(appRoot, file)} (${fs.statSync(file).size} bytes)`);
}

export async function runStep40DiagramFocusParity(pageSend, screenshotsDir, appRoot) {
  console.log('\n[E2E Step 40] Verifying Diagram Focus interaction parity (PRD story 7, Focus state)...');
  const ids = await evalExpr(
    pageSend,
    `(async () => { const s = () => ${STORE}.getState();
      const pid = s().addPage('Step40'); s().setActivePage(pid);
      s().setViewport(pid, { x: 0, y: 0, zoom: 1 }); s().setSelectedNodes([]); s().setSelectedEdges([]); s().setToolMode('select');
      const diagId = s().addNode({ type: 'diagram', position: { x: 60, y: 90 }, width: 760, height: 460, locked: false, data: { label: 'F40', title: 'F40', locked: false } });
      const a = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 60, y: 60 }, data: { label: 'Alpha', shapeType: 'rounded' } });
      const b = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 60, y: 260 }, data: { label: 'Beta', shapeType: 'rounded' } });
      const l = s().addDiagramInnerNode(diagId, { type: 'line', position: { x: 360, y: 260 }, data: { label: '' } });
      const e = s().addDiagramInnerEdge(diagId, { source: a, target: b, sourceHandle: 'bottom', targetHandle: 'top' });
      s().setDiagramViewport(diagId, { x: 0, y: 0, zoom: 1 }); s().setActiveDiagramSelection(null);
      await new Promise((r) => setTimeout(r, 400)); return { diagId, a, b, l, e }; })()`
  );
  assert(ids?.diagId && ids.a && ids.b && ids.l && ids.e, 'Step 40 fixture failed', ids);
  const { diagId, a, l, e: edgeId } = ids;

  const fb = await rectOf(pageSend, `[data-testid='diagram-focus-${diagId}']`);
  assert(fb, 'Focus button must render');
  await clickAt(pageSend, fb.x, fb.y);
  await sleep(900);
  assert(await evalExpr(pageSend, `Boolean(document.querySelector("${MODAL}"))`), 'Focus modal must open');
  const fitBtn = await rectOf(pageSend, `[data-testid='focus-diagram-fit']`);
  await clickAt(pageSend, fitBtn.x, fitBtn.y);
  await sleep(500);
  const inner = (id) => `${MODAL} [data-testid='diagram-inner-node-${id}']`;
  const vpSel = `${MODAL} [data-diagram-viewport='true']`;

  // ---- d. handles on a selected object in Focus ----
  let ar = await rectOf(pageSend, inner(a));
  assert(ar, 'Focus: inner A must render');
  await clickAt(pageSend, ar.x, ar.y);
  let doc = await readDoc(pageSend, diagId);
  assert(doc.selection?.nodeIds?.[0] === a, 'Focus: clicking an inner object must select it', doc.selection);
  const h = await evalExpr(
    pageSend,
    `(() => { const n = document.querySelector(${JSON.stringify(inner(a))});
      const sel = (p) => Array.from(n.querySelectorAll(p)).map((x) => x.getAttribute('data-testid'));
      return { resize: sel("[data-testid^='diagram-inner-resize-']"), plus: sel("[data-testid^='diagram-inner-plus-${a}-']") }; })()`
  );
  const resizeNames = h.resize.map((t) => t.replace('diagram-inner-resize-', '')).sort();
  assert(JSON.stringify(resizeNames) === JSON.stringify(['e', 'n', 'ne', 'nw', 's', 'se', 'sw', 'w']), 'Focus: 4 corner + 4 edge Resize handles', h);
  assert(h.plus.length === 4, 'Focus: 4 edge `+` handles', h);
  console.log('  ✓ Focus: 4 corner + 4 edge Resize handles and 4 `+` handles on the selected object');
  await screenshot(pageSend, screenshotsDir, appRoot, '40_diagram_focus_parity_handles.png');

  const w0 = byId(doc, a).w;
  const h0 = byId(doc, a).h;
  const se = await rectOf(pageSend, `${inner(a)} [data-testid='diagram-inner-resize-se']`);
  await dragMouse(pageSend, { startX: se.x, startY: se.y, endX: se.x + 60, endY: se.y + 36, steps: 8 });
  await sleep(200);
  doc = await readDoc(pageSend, diagId);
  assert(byId(doc, a).w > w0 + 20 && byId(doc, a).h > h0 + 10, 'Focus: dragging the SE handle must enlarge the object', { w0, h0, now: byId(doc, a) });
  console.log('  ✓ Focus: drag-resize (SE) enlarges the object');

  const lr = await rectOf(pageSend, inner(l));
  await clickAt(pageSend, lr.x, lr.y);
  doc = await readDoc(pageSend, diagId);
  assert(doc.selection?.nodeIds?.[0] === l, 'Focus: clicking the Line must select it', doc.selection);
  const lw0 = byId(doc, l).w;
  const end = await rectOf(pageSend, `${inner(l)} [data-testid='diagram-line-handle-end']`);
  assert(end, 'Focus: selected Line must show endpoint handles');
  await dragMouse(pageSend, { startX: end.x, startY: end.y, endX: end.x + 70, endY: end.y, steps: 8 });
  await sleep(200);
  doc = await readDoc(pageSend, diagId);
  assert(byId(doc, l).w > lw0 + 30, 'Focus: dragging a Line endpoint must resize the Line', { lw0, now: byId(doc, l).w });
  console.log('  ✓ Focus: Line endpoint drag resizes the Line');

  // ---- a. keyboard parity ----
  ar = await rectOf(pageSend, inner(a));
  await clickAt(pageSend, ar.x, ar.y);
  doc = await readDoc(pageSend, diagId);
  const page0 = doc.pageNodeCount;
  const inner0 = doc.nodes.length;
  const edges0 = doc.edges.length;
  await press(pageSend, 'Tab');
  doc = await readDoc(pageSend, diagId);
  assert(doc.nodes.length === inner0 + 1 && doc.edges.length === edges0 + 1 && doc.pageNodeCount === page0, 'Focus: Tab must add a connected child inside the Diagram only', { inner: doc.nodes.length, edges: doc.edges.length, page: doc.pageNodeCount });
  const child = doc.selection.nodeIds[0];
  assert(child && child !== a, 'Focus: Tab child must be selected', doc.selection);
  await press(pageSend, 'Enter');
  doc = await readDoc(pageSend, diagId);
  assert(doc.nodes.length === inner0 + 2 && doc.pageNodeCount === page0, 'Focus: Enter must add a sibling inside the Diagram only', { inner: doc.nodes.length, page: doc.pageNodeCount });
  const sib = doc.selection.nodeIds[0];
  assert(sib && sib !== child, 'Focus: sibling must be selected', doc.selection);
  assert(doc.focusedDiagramId === diagId, 'Focus: Enter on an inner object must not leave Focus', doc.focusedDiagramId);
  await typeChar(pageSend, 'x');
  doc = await readDoc(pageSend, diagId);
  assert(doc.selection?.editingItemId === sib, 'Focus: typing must start inline editing of the selected object', doc.selection);
  const typed = await evalExpr(pageSend, `document.querySelector("${inner(sib)} [data-testid='diagram-inner-label-input']")?.value ?? null`);
  assert(typed === 'x', 'Focus: type-to-edit replaces the label with the typed char', typed);
  await pageSend('Input.insertText', { text: 'yz' });
  await press(pageSend, 'Enter');
  doc = await readDoc(pageSend, diagId);
  assert(byId(doc, sib).label === 'xyz' && !doc.selection?.editingItemId, 'Focus: committing the typed text edits the label', { label: byId(doc, sib).label, sel: doc.selection });
  await press(pageSend, 'Space');
  doc = await readDoc(pageSend, diagId);
  assert(doc.selection?.editingItemId === sib, 'Focus: Space must start editing (append) the selected object', doc.selection);
  const appended = await evalExpr(pageSend, `document.querySelector("${inner(sib)} [data-testid='diagram-inner-label-input']")?.value ?? null`);
  assert(typeof appended === 'string' && appended.startsWith('xyz'), 'Focus: Space keeps the existing content and appends to it', appended);
  await press(pageSend, 'Escape');
  doc = await readDoc(pageSend, diagId);
  assert(doc.pageNodeCount === page0 && doc.focusedDiagramId === diagId, 'Focus: keyboard editing created no Page objects and stayed in Focus', doc);
  console.log('  ✓ Focus keyboard: Tab child (connected) / Enter sibling / type / Space act inside the Diagram, Page node count unchanged');

  // ---- b. double-click a Connector adds a label ----
  await select(pageSend, diagId, [], []);
  await sleep(150);
  const ep = await evalExpr(
    pageSend,
    `(() => { const g = document.querySelector("${MODAL} [data-testid='mindmap-edge-${edgeId}']"); const p = g && g.querySelector('path'); if (!p) return null;
      const len = p.getTotalLength(); const m = p.getScreenCTM();
      for (const f of [0.8, 0.85, 0.7, 0.9, 0.2, 0.15]) { const pt = p.getPointAtLength(len * f);
        const x = Math.round(pt.x * m.a + pt.y * m.c + m.e), y = Math.round(pt.x * m.b + pt.y * m.d + m.f);
        const hit = document.elementFromPoint(x, y); if (hit && hit.closest("[data-testid='mindmap-edge-${edgeId}']")) return { x, y }; }
      return null; })()`
  );
  assert(ep, 'Focus: Connector path must render');
  await dblClickAt(pageSend, ep.x, ep.y);
  assert(await evalExpr(pageSend, `Boolean(document.querySelector("${MODAL} [data-testid='diagram-edge-label-input']"))`), 'Focus: double-clicking a Connector must open the attached label editor');
  await pageSend('Input.insertText', { text: 'focus-yes' });
  await sleep(100);
  await press(pageSend, 'Enter');
  doc = await readDoc(pageSend, diagId);
  assert(doc.edges.find((x) => x.id === edgeId)?.label === 'focus-yes', 'Focus: Connector label must be committed', doc.edges);
  console.log('  ✓ Focus: double-click Connector adds an attached text label');

  // ---- d. remaining tool shortcuts ----
  const tools = [
    { key: 't', type: 'text', mode: 'text' },
    { key: 'i', type: 'image', mode: 'image' },
    { key: 'l', type: 'line', mode: 'line' },
    { key: 'f', type: 'frame', mode: 'frame' },
  ];
  await evalExpr(pageSend, `${STORE}.getState().setDiagramViewport(${JSON.stringify(diagId)}, { x: 0, y: 0, zoom: 0.5 })`);
  await sleep(300);
  for (const tool of tools) {
    await select(pageSend, diagId, [], []);
    await typeChar(pageSend, tool.key);
    doc = await readDoc(pageSend, diagId);
    assert(doc.toolMode === tool.mode, `Focus: ${tool.key.toUpperCase()} must select the ${tool.mode} tool`, doc.toolMode);
    const before = new Set(doc.nodes.map((n) => n.id));
    const spot = await evalExpr(
      pageSend,
      `(() => { const vp = document.querySelector(${JSON.stringify(vpSel)}); const r = vp.getBoundingClientRect();
        for (let y = Math.max(r.top + 40, 70); y < Math.min(r.bottom - 24, innerHeight - 140); y += 24)
          for (let x = Math.max(r.left + 24, 90); x < Math.min(r.right - 24, innerWidth - 40); x += 24) {
            const hit = document.elementFromPoint(x, y);
            if (hit === vp || (hit && hit.getAttribute('data-diagram-world') === 'true' && vp.contains(hit))) return { x: Math.round(x), y: Math.round(y) }; }
        return null; })()`
    );
    assert(spot, `Focus: no empty canvas spot for tool ${tool.key}`);
    await clickAt(pageSend, spot.x, spot.y);
    doc = await readDoc(pageSend, diagId);
    const made = doc.nodes.filter((n) => !before.has(n.id));
    assert(made.length === 1 && made[0].type === tool.type, `Focus: ${tool.key.toUpperCase()} + click must create exactly one ${tool.type}`, made);
    assert(doc.pageNodeCount === page0, `Focus: tool ${tool.key} must not create a Page object`, doc.pageNodeCount);
  }
  console.log('  ✓ Focus: T / I / L / F shortcuts select their tools and create Diagram objects (no Page objects)');
  await evalExpr(pageSend, `${STORE}.getState().setDiagramViewport(${JSON.stringify(diagId)}, { x: 0, y: 0, zoom: 1 })`);
  await select(pageSend, diagId, [], []);
  await sleep(300);

  // ---- c. Focus node Floating Action Bar drag handle ----
  // After Fit the bar can sit under the Focus left toolbar overlay; pan (real state) so it is on open canvas.
  await evalExpr(pageSend, `${STORE}.getState().setDiagramViewport(${JSON.stringify(diagId)}, { x: 220, y: 90, zoom: 1 })`);
  await select(pageSend, diagId, [a], []);
  await sleep(900);
  await barDragScenario(pageSend, MODAL, diagId, 'Focus diagram node bar', 'node', inner(a));
  await screenshot(pageSend, screenshotsDir, appRoot, '41_diagram_focus_parity_node_bar_dragged.png');

  const done = await rectOf(pageSend, `[data-testid='focus-diagram-done']`);
  await clickAt(pageSend, done.x, done.y);
  await sleep(600);
  console.log('  ✓ Step 40 passed');
}
