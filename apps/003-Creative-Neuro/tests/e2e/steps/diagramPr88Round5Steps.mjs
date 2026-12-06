/**
 * Real-Chrome CDP E2E for PR #88 round-5 todos (#85, #89). Real CDP input only (rules.md 9.1):
 *  - #89 A: a selected Connector's endpoint handle can be dragged even when the node's hover `+`
 *           handles (or an elevated selected node) sit on top of it -> the edge retargets.
 *  - #85 B: side / horizontal wheel over the Mermaid editor scrolls it (Page and Focus) for real wheel
 *           shapes (deltaX with small deltaY, shift, meta / ctrl), also when the gesture started on the
 *           canvas just next to the panel; the canvas must not zoom.
 *  - #89 C: Focus zoom only affects the canvas interior: every ctrl / meta wheel is preventDefault'ed
 *           (otherwise Chrome page-zooms the whole UI), toolbar / header boxes and the visual viewport
 *           scale stay unchanged.
 */
import fs from 'node:fs';
import path from 'node:path';
import { sleep, evalExpr, clickAt } from './cdpHelpers.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const MOD = { shift: 8, ctrl: 2, meta: 4 };

function assert(cond, message, detail) {
  if (!cond) throw new Error(`${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
}

async function screenshot(pageSend, screenshotsDir, appRoot, name) {
  const ss = await pageSend('Page.captureScreenshot', { format: 'png' });
  const file = path.join(screenshotsDir, name);
  fs.writeFileSync(file, Buffer.from(ss.result.data, 'base64'));
  console.log(`  ✓ Real browser screenshot: ${path.relative(appRoot, file)} (${fs.statSync(file).size} bytes)`);
}

const mouseMove = (pageSend, x, y, buttons = 0) =>
  pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(x), y: Math.round(y), button: buttons ? 'left' : 'none', buttons });

const wheel = async (pageSend, x, y, { dx = 0, dy = 0, modifiers = 0 }) => {
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseWheel', x: Math.round(x), y: Math.round(y), deltaX: dx, deltaY: dy, modifiers,
  });
  await sleep(60);
};

async function rectOf(pageSend, selector) {
  return evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; })()`
  );
}

async function freshPage(pageSend, title) {
  await evalExpr(
    pageSend,
    `(() => { const st = ${STORE}.getState(); const id = st.addPage(${JSON.stringify(title)}); st.setActivePage(id);
      st.setViewport(id, { x: 0, y: 0, zoom: 1 }); st.setSelectedNodes([]); st.setSelectedEdges([]); })()`
  );
  await sleep(300);
}

// ---------------------------------------------------------------------------------------------
// A. Connector endpoint vs hover handles
// ---------------------------------------------------------------------------------------------
export async function stepA(pageSend, screenshotsDir, appRoot) {
  console.log('  [37-A] Connector endpoint drag is not blocked by node hover handles (Page + Diagram)');
  for (const variant of ['nodes selected too (elevated)', 'only the connector selected']) {
    await freshPage(pageSend, 'Step37 A page');
    const { edgeId } = await evalExpr(
      pageSend,
      `(async () => {
        const s = () => ${STORE}.getState();
        const n1 = s().addNode({ type: 'shape', position: { x: 180, y: 220 }, width: 140, height: 80, data: { label: 'S', shapeType: 'rectangle' } });
        const n2 = s().addNode({ type: 'shape', position: { x: 480, y: 320 }, width: 140, height: 80, data: { label: 'T', shapeType: 'rectangle' } });
        const edgeId = s().addEdge({ source: n1, target: n2, sourceHandle: 'right', targetHandle: 'left', data: { routingType: 'straight' } });
        s().setSelectedNodes(${variant.startsWith('nodes') ? '[n1, n2]' : '[]'});
        s().setSelectedEdges([edgeId]);
        await new Promise((r) => setTimeout(r, 500));
        return { edgeId };
      })()`
    );
    for (const which of ['source', 'target']) {
      const pt = await rectOf(pageSend, `[data-testid="edge-endpoint-${which}-${edgeId}"]`);
      assert(pt, `endpoint handle ${which} must render`);
      // Hover inside the node next to the endpoint first (reveals the node's `+`), then onto the endpoint.
      const inward = which === 'source' ? -25 : 25;
      await mouseMove(pageSend, pt.cx + inward, pt.cy);
      await mouseMove(pageSend, pt.cx, pt.cy);
      await sleep(250);
      const hit = await evalExpr(
        pageSend,
        `(() => { const e = document.elementFromPoint(${pt.cx}, ${pt.cy}); return e ? (e.getAttribute('data-testid') || '') + ' ' + String(e.className?.baseVal ?? e.className) : ''; })()`
      );
      assert(hit.includes(`edge-endpoint-${which}-${edgeId}`), `[${variant}] ${which} endpoint must win the hit-test over node handles`, hit);
      await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(pt.cx), y: Math.round(pt.cy), button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= 5; i++) { await mouseMove(pageSend, pt.cx, pt.cy + i * 6, 1); await sleep(30); }
      await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(pt.cx), y: Math.round(pt.cy + 30), button: 'left', buttons: 0 });
      await sleep(300);
      const data = await evalExpr(pageSend, `${STORE}.getState().edges['${edgeId}']?.data`);
      const anchor = data?.[`${which}Anchor`];
      assert(anchor && Math.abs(anchor.offset - 0.5) > 0.1, `[${variant}] dragging the ${which} endpoint must move its anchor`, data);
      assert(Object.keys(await evalExpr(pageSend, `${STORE}.getState().edges`)).includes(edgeId), 'edge must still exist (retargeted, not recreated)');
    }
    console.log(`    ✓ Page [${variant}]: both endpoints win the hit-test and retarget the edge`);
  }
  await screenshot(pageSend, screenshotsDir, appRoot, 'e2e-step37-connector-endpoint.png');

  // Hover `+` of the end nodes is suppressed while the connector is selected, shown again otherwise.
  const plusOpacity = (nodeId, dir) =>
    evalExpr(
      pageSend,
      `(() => { const h = document.querySelector(".react-flow__node[data-id='${nodeId}'] .react-flow__handle.source.react-flow__handle-${dir}");
        return h ? { opacity: getComputedStyle(h).opacity, pe: getComputedStyle(h).pointerEvents } : null; })()`
    );
  await freshPage(pageSend, 'Step37 A plus');
  const ids = await evalExpr(
    pageSend,
    `(() => { const s = () => ${STORE}.getState();
      const n1 = s().addNode({ type: 'shape', position: { x: 180, y: 220 }, width: 140, height: 80, data: { label: 'S', shapeType: 'rectangle' } });
      const n2 = s().addNode({ type: 'shape', position: { x: 480, y: 320 }, width: 140, height: 80, data: { label: 'T', shapeType: 'rectangle' } });
      const n3 = s().addNode({ type: 'shape', position: { x: 180, y: 480 }, width: 140, height: 80, data: { label: 'O', shapeType: 'rectangle' } });
      const e = s().addEdge({ source: n1, target: n2, sourceHandle: 'right', targetHandle: 'left', data: { routingType: 'straight' } });
      s().setSelectedEdges([e]); return { n1, n3 }; })()`
  );
  await sleep(400);
  const r1 = await rectOf(pageSend, `.react-flow__node[data-id='${ids.n1}']`);
  await mouseMove(pageSend, r1.cx, r1.cy);
  await sleep(300);
  const sel = await plusOpacity(ids.n1, 'right');
  assert(sel && Number(sel.opacity) === 0 && sel.pe === 'none', 'hover + of a selected connector end node must be suppressed', sel);
  const r3 = await rectOf(pageSend, `.react-flow__node[data-id='${ids.n3}']`);
  await mouseMove(pageSend, r3.cx, r3.cy);
  await sleep(300);
  const other = await plusOpacity(ids.n3, 'right');
  assert(other && Number(other.opacity) > 0.9, 'hover + of an unrelated node must still appear', other);
  console.log('    ✓ Page: end-node hover + suppressed while selected, unrelated node keeps its +');

  // Diagram (shared interaction layer): same suppression.
  await freshPage(pageSend, 'Step37 A diagram');
  const dg = await evalExpr(
    pageSend,
    `(async () => { const s = () => ${STORE}.getState();
      const diagId = s().addNode({ type: 'diagram', position: { x: 120, y: 80 }, width: 640, height: 420, locked: false, data: { label: 'D', title: 'D', locked: false } });
      const a = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 60, y: 60 }, data: { label: 'A', shapeType: 'rectangle' } });
      const b = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 360, y: 200 }, data: { label: 'B', shapeType: 'rectangle' } });
      const c = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 60, y: 280 }, data: { label: 'C', shapeType: 'rectangle' } });
      const eid = s().addDiagramInnerEdge(diagId, { source: a, target: b });
      s().setDiagramMode(diagId, 'editing');
      s().setActiveDiagramSelection({ diagramPath: [diagId], nodeIds: [], edgeIds: [eid], editingItemId: null });
      await new Promise((r) => setTimeout(r, 600)); return { diagId, a, c }; })()`
  );
  const dOpacity = (id) =>
    evalExpr(pageSend, `(() => { const h = document.querySelector("[data-testid='diagram-inner-plus-${id}-right']"); return h ? { opacity: getComputedStyle(h).opacity, pe: getComputedStyle(h).pointerEvents } : null; })()`);
  const ra = await rectOf(pageSend, `[data-testid='diagram-inner-node-${dg.a}']`);
  await mouseMove(pageSend, ra.cx, ra.cy);
  await sleep(350);
  const dSel = await dOpacity(`${dg.a}`);
  assert(dSel && Number(dSel.opacity) === 0 && dSel.pe === 'none', 'Diagram: hover + of a selected connector end node must be suppressed', dSel);
  const rc = await rectOf(pageSend, `[data-testid='diagram-inner-node-${dg.c}']`);
  await mouseMove(pageSend, rc.cx, rc.cy);
  await sleep(350);
  const dOther = await dOpacity(`${dg.c}`);
  assert(dOther && Number(dOther.opacity) > 0.9, 'Diagram: unrelated node keeps its hover +', dOther);
  console.log('    ✓ Diagram: end-node hover + suppressed while the connector is selected');
}

// ---------------------------------------------------------------------------------------------
// B. Mermaid editor side wheel (Page + Focus)
// ---------------------------------------------------------------------------------------------
export async function stepB(pageSend, screenshotsDir, appRoot) {
  console.log('  [37-B] Mermaid editor side wheel with real wheel shapes (Page + Focus)');
  await freshPage(pageSend, 'Step37 B');
  const { diagId } = await evalExpr(
    pageSend,
    `(async () => { const s = () => ${STORE}.getState();
      const diagId = s().addNode({ type: 'diagram', position: { x: 80, y: 60 }, width: 640, height: 420, locked: false, data: { label: 'W', title: 'W', locked: false } });
      const a = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 40, y: 30 }, data: { label: 'A', shapeType: 'rectangle' } });
      const b = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 440, y: 230 }, data: { label: 'B', shapeType: 'rectangle' } });
      s().addDiagramInnerEdge(diagId, { source: a, target: b });
      s().setDiagramViewport(diagId, { x: 30, y: 20, zoom: 0.8 });
      s().setDiagramMode(diagId, 'editing'); s().setDiagramMermaidPanelOpen(diagId, true);
      await new Promise((r) => setTimeout(r, 600)); return { diagId }; })()`
  );
  const setCode = async (long) => {
    const code = long ? 'flowchart TB\\n  rec_9["' + 'long-'.repeat(150) + '"]' : 'flowchart TB\\n  A-->B';
    await evalExpr(pageSend, `${STORE}.getState().setDiagramMermaidCode(${JSON.stringify(diagId)}, '${code}')`);
    await sleep(500);
  };
  const shapes = [
    { name: 'side wheel (deltaX only)', dx: 120, dy: 0, modifiers: 0 },
    { name: 'trackpad horizontal (deltaX + small deltaY)', dx: 120, dy: 6, modifiers: 0 },
    { name: 'small side-wheel notch (deltaX 4 + deltaY 1)', dx: 4, dy: 1, modifiers: 0 },
    { name: 'shift + vertical wheel', dx: 0, dy: 120, modifiers: MOD.shift },
    { name: 'shift + deltaX', dx: 120, dy: 0, modifiers: MOD.shift },
    { name: 'meta + deltaX', dx: 120, dy: 0, modifiers: MOD.meta },
    { name: 'ctrl + deltaX', dx: 120, dy: 0, modifiers: MOD.ctrl },
  ];
  const snapshot = (scope) =>
    evalExpr(
      pageSend,
      `(() => { const sc = document.querySelector(${JSON.stringify(scope + ' .cm-scroller')}); const r = sc.getBoundingClientRect();
        const st = ${STORE}.getState();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, sl: sc.scrollLeft, sw: sc.scrollWidth, cw: sc.clientWidth,
          dvp: st.nodes[${JSON.stringify(diagId)}].data.diagram.viewport,
          rf: [...document.querySelectorAll('.react-flow__viewport')].map((e) => e.style.transform).join('|') }; })()`
    );
  const scopes = {
    Page: `[data-testid='diagram-node-${diagId}'] [data-testid='diagram-mermaid-panel-${diagId}']`,
    Focus: `[data-testid='focus-diagram-modal'] [data-testid='diagram-mermaid-panel-${diagId}']`,
  };
  const runShapes = async (label, scope) => {
    await setCode(true);
    for (const shape of shapes) {
      const before = await snapshot(scope);
      assert(before.sw > before.cw, `${label}: long line must overflow`, before);
      await mouseMove(pageSend, before.x - 40, before.y);
      await mouseMove(pageSend, before.x, before.y);
      await wheel(pageSend, before.x, before.y, { dx: shape.dx, dy: shape.dy, modifiers: shape.modifiers });
      await sleep(200);
      const after = await snapshot(scope);
      assert(after.sl > before.sl, `${label}: ${shape.name} must scroll the Mermaid editor horizontally`, { before: before.sl, after: after.sl });
      assert(
        JSON.stringify(after.dvp) === JSON.stringify(before.dvp) && after.rf === before.rf,
        `${label}: ${shape.name} must not pan / zoom any canvas`, { before: before.rf, after: after.rf }
      );
    }
    console.log(`    ✓ ${label}: ${shapes.length} real wheel shapes scroll the editor, canvas untouched`);
    // Short content: nothing to scroll, but the canvas still must not zoom.
    await setCode(false);
    const before = await snapshot(scope);
    await mouseMove(pageSend, before.x - 40, before.y);
    await mouseMove(pageSend, before.x, before.y);
    await wheel(pageSend, before.x, before.y, { dx: 120, dy: 4 });
    await sleep(200);
    const after = await snapshot(scope);
    assert(after.rf === before.rf, `${label}: side wheel over short content must not zoom the canvas`);
    console.log(`    ✓ ${label}: short content, side wheel does not zoom the canvas`);
  };
  await runShapes('Page editor', scopes.Page);

  // Over the canvas area the side wheel still zooms (unchanged).
  await freshPage(pageSend, 'Step37 B canvas zoom');
  const pageTf = () => evalExpr(pageSend, `document.querySelector('.react-flow__viewport').style.transform`);
  const z0 = await pageTf();
  await mouseMove(pageSend, 900, 560);
  await wheel(pageSend, 900, 560, { dx: -120, dy: 0 });
  await sleep(200);
  const z1 = await pageTf();
  assert(z1 !== z0, 'side wheel over the Page canvas must still zoom', { z0, z1 });
  await wheel(pageSend, 900, 560, { dx: 120, dy: 0 }); // zoom back so later steps start from the same view
  await sleep(200);
  console.log(`    ✓ Page canvas side wheel still zooms (${z0} -> ${z1})`);

  // Focus
  await freshPage(pageSend, 'Step37 B focus');
  const fid = await evalExpr(
    pageSend,
    `(async () => { const s = () => ${STORE}.getState();
      const diagId = s().addNode({ type: 'diagram', position: { x: 80, y: 60 }, width: 640, height: 420, locked: false, data: { label: 'F', title: 'F', locked: false } });
      const a = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 40, y: 30 }, data: { label: 'A', shapeType: 'rectangle' } });
      const b = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 440, y: 230 }, data: { label: 'B', shapeType: 'rectangle' } });
      s().addDiagramInnerEdge(diagId, { source: a, target: b });
      s().setDiagramMode(diagId, 'editing'); s().setDiagramMermaidPanelOpen(diagId, true);
      await new Promise((r) => setTimeout(r, 600)); return diagId; })()`
  );
  const focusBtn = await rectOf(pageSend, `[data-testid='diagram-focus-${fid}']`);
  await clickAt(pageSend, focusBtn.cx, focusBtn.cy);
  await sleep(800);
  assert(await evalExpr(pageSend, `Boolean(document.querySelector("[data-testid='focus-diagram-modal']"))`), 'Focus modal must open from a real click', { focusBtn, hit: await evalExpr(pageSend, `(() => { const e = document.elementFromPoint(${focusBtn.cx}, ${focusBtn.cy}); return e ? e.tagName + ' ' + String(e.className?.baseVal ?? e.className).slice(0, 80) + ' ' + (e.closest('[data-testid]')?.getAttribute('data-testid') || '') : null; })()`) });
  const focusScope = `[data-testid='focus-diagram-modal'] [data-testid='diagram-mermaid-panel-${fid}']`;
  const long = 'flowchart TB\\n  rec_9["' + 'long-'.repeat(150) + '"]';
  await evalExpr(pageSend, `${STORE}.getState().setDiagramMermaidCode(${JSON.stringify(fid)}, '${long}')`);
  await sleep(500);
  const fsnap = () =>
    evalExpr(
      pageSend,
      `(() => { const sc = document.querySelector(${JSON.stringify(focusScope + ' .cm-scroller')}); const r = sc.getBoundingClientRect();
        const vp = document.querySelector("[data-testid='focus-diagram-modal'] [data-diagram-viewport='true'] > div, [data-testid='focus-diagram-modal'] [data-diagram-viewport='true']");
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, sl: sc.scrollLeft, dvp: ${STORE}.getState().nodes[${JSON.stringify(fid)}].data.diagram.viewport,
          tf: [...document.querySelectorAll("[data-testid='focus-diagram-modal'] [data-diagram-viewport='true'] *")].slice(0, 3).map((e) => e.style.transform).join('|') }; })()`
    );
  for (const shape of shapes) {
    const b0 = await fsnap();
    await mouseMove(pageSend, b0.x - 40, b0.y);
    await mouseMove(pageSend, b0.x, b0.y);
    await wheel(pageSend, b0.x, b0.y, { dx: shape.dx, dy: shape.dy, modifiers: shape.modifiers });
    await sleep(200);
    const a0 = await fsnap();
    assert(a0.sl > b0.sl, `Focus: ${shape.name} must scroll the Mermaid editor horizontally`, { before: b0.sl, after: a0.sl });
    assert(a0.tf === b0.tf, `Focus: ${shape.name} must not zoom / pan the canvas`, { before: b0.tf, after: a0.tf });
  }
  console.log(`    ✓ Focus: ${shapes.length} real wheel shapes scroll the editor, canvas untouched`);
  // Canvas gesture ending right at the panel boundary, then the pointer moves < 12px into the panel.
  const f0 = await fsnap();
  await mouseMove(pageSend, f0.l - 5, f0.y);
  await wheel(pageSend, f0.l - 5, f0.y, { dx: 40, dy: 0 });
  const f1 = await fsnap();
  await mouseMove(pageSend, f0.l + 5, f0.y);
  await wheel(pageSend, f0.l + 5, f0.y, { dx: 120, dy: 3 });
  await sleep(200);
  const f2 = await fsnap();
  assert(f2.sl > f1.sl, 'Focus: wheel inside the panel scrolls the editor even right after a canvas gesture next to it', { f1: f1.sl, f2: f2.sl });
  assert(f2.tf === f1.tf && JSON.stringify(f2.dvp) === JSON.stringify(f1.dvp), 'Focus: canvas must not zoom for a wheel inside the panel', { f1, f2 });
  console.log('    ✓ Focus: wheel inside the panel wins over a canvas gesture that ended < 12px away');
  // Over the Focus canvas the side wheel still zooms.
  const cv = await rectOf(pageSend, `[data-testid='focus-diagram-modal'] [data-diagram-viewport='true']`);
  const zb = await evalExpr(pageSend, `${STORE}.getState().nodes[${JSON.stringify(fid)}].data.diagram.viewport.zoom`);
  await mouseMove(pageSend, cv.cx, cv.cy);
  await wheel(pageSend, cv.cx, cv.cy, { dx: -120, dy: 0 });
  await sleep(200);
  const za = await evalExpr(pageSend, `${STORE}.getState().nodes[${JSON.stringify(fid)}].data.diagram.viewport.zoom`);
  assert(za !== zb, 'side wheel over the Focus canvas still zooms', { zb, za });
  console.log(`    ✓ Focus canvas side wheel still zooms (${zb} -> ${za})`);
  await screenshot(pageSend, screenshotsDir, appRoot, 'e2e-step37-focus-mermaid-wheel.png');
  // Leave Focus for the next sub-step.
  const done = await rectOf(pageSend, `[data-testid='focus-diagram-done']`);
  await clickAt(pageSend, done.cx, done.cy);
  await sleep(600);
}

// ---------------------------------------------------------------------------------------------
// C. Focus zoom must not leak into the UI
// ---------------------------------------------------------------------------------------------
export async function stepC(pageSend, screenshotsDir, appRoot) {
  console.log('  [37-C] Focus zoom only affects the canvas interior (no browser page zoom, UI boxes unchanged)');
  await freshPage(pageSend, 'Step37 C');
  const diagId = await evalExpr(
    pageSend,
    `(async () => { const s = () => ${STORE}.getState();
      const diagId = s().addNode({ type: 'diagram', position: { x: 80, y: 60 }, width: 640, height: 420, locked: false, data: { label: 'Z', title: 'Z', locked: false } });
      const a = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 40, y: 30 }, data: { label: 'A', shapeType: 'rectangle' } });
      s().setDiagramMode(diagId, 'editing');
      window.__step37Wheels = []; window.addEventListener('wheel', (e) => window.__step37Wheels.push(e), { capture: true, passive: true });
      await new Promise((r) => setTimeout(r, 500)); return diagId; })()`
  );
  const focusBtn = await rectOf(pageSend, `[data-testid='diagram-focus-${diagId}']`);
  await clickAt(pageSend, focusBtn.cx, focusBtn.cy);
  await sleep(800);
  const boxes = () =>
    evalExpr(
      pageSend,
      `(() => { const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round); };
        const m = "[data-testid='focus-diagram-modal']";
        return { header: r(m + ' header'), toolbar: r(m + ' > div.flex-1 > :first-child'), canvas: r(m + " [data-diagram-viewport='true']"),
          vv: window.visualViewport.scale, iw: window.innerWidth, ih: window.innerHeight, docW: document.documentElement.scrollWidth }; })()`
    );
  const before = await boxes();
  assert(before.header && before.toolbar, 'Focus header and left toolbar must exist', before);
  await screenshot(pageSend, screenshotsDir, appRoot, 'e2e-step37-focus-before-zoom.png');
  const cv = await rectOf(pageSend, `[data-testid='focus-diagram-modal'] [data-diagram-viewport='true']`);
  const regions = [
    ['canvas', cv.cx, cv.cy],
    ['header', 600, 28],
    ['left toolbar', 28, 300],
  ];
  for (const modName of ['ctrl', 'meta']) {
    await evalExpr(pageSend, 'window.__step37Wheels.length = 0');
    for (const [, x, y] of regions) await mouseMove(pageSend, x, y);
    await mouseMove(pageSend, cv.cx, cv.cy);
    // Zoom in a lot (hits max zoom, then keeps wheeling), zoom out past min, tiny deltas (pinch deadzone), pure deltaX.
    for (let i = 0; i < 40; i++) await wheel(pageSend, cv.cx, cv.cy, { dy: -40, modifiers: MOD[modName] });
    for (let i = 0; i < 6; i++) await wheel(pageSend, cv.cx, cv.cy, { dy: -40, modifiers: MOD[modName] });
    await screenshot(pageSend, screenshotsDir, appRoot, `e2e-step37-focus-zoomed-in-${modName}.png`);
    const mid = await boxes();
    for (let i = 0; i < 70; i++) await wheel(pageSend, cv.cx, cv.cy, { dy: 40, modifiers: MOD[modName] });
    for (let i = 0; i < 6; i++) await wheel(pageSend, cv.cx, cv.cy, { dy: 40, modifiers: MOD[modName] });
    for (let i = 0; i < 3; i++) await wheel(pageSend, cv.cx, cv.cy, { dy: -2, modifiers: MOD[modName] });
    await wheel(pageSend, cv.cx, cv.cy, { dx: 40, dy: 0, modifiers: MOD[modName] });
    for (const [, x, y] of regions.slice(1)) await wheel(pageSend, x, y, { dy: -40, modifiers: MOD[modName] });
    const after = await boxes();
    for (const [name, b] of [['zoomed in', mid], ['after zoom out / edge cases', after]]) {
      assert(b.vv === 1 && b.iw === before.iw && b.docW === before.docW, `${modName}: browser page zoom must not change (${name})`, { before, b });
      assert(JSON.stringify(b.header) === JSON.stringify(before.header), `${modName}: header box must be unchanged (${name})`, { before: before.header, b: b.header });
      assert(JSON.stringify(b.toolbar) === JSON.stringify(before.toolbar), `${modName}: left toolbar box must be unchanged (${name})`, { before: before.toolbar, b: b.toolbar });
      assert(JSON.stringify(b.canvas) === JSON.stringify(before.canvas), `${modName}: canvas frame box must be unchanged (${name})`, { before: before.canvas, b: b.canvas });
    }
    const verdict = await evalExpr(
      pageSend,
      `(() => { const w = window.__step37Wheels; const mod = ${JSON.stringify(modName)} === 'ctrl' ? 'ctrlKey' : 'metaKey';
        const open = w.filter((e) => e[mod] && !e.defaultPrevented); return { total: w.length, notPrevented: open.length, sample: open.slice(0, 3).map((e) => [e.deltaX, e.deltaY, Math.round(e.clientX), Math.round(e.clientY)]) }; })()`
    );
    assert(verdict.total > 100 && verdict.notPrevented === 0, `${modName}+wheel in Focus must always be preventDefault'ed (else Chrome page-zooms the whole UI)`, verdict);
    console.log(`    ✓ Focus ${modName}+wheel: ${verdict.total} real wheel events all prevented, header / toolbar / canvas boxes and visualViewport.scale unchanged`);
  }
  await screenshot(pageSend, screenshotsDir, appRoot, 'e2e-step37-focus-after-zoom.png');
  const done = await rectOf(pageSend, `[data-testid='focus-diagram-done']`);
  await clickAt(pageSend, done.cx, done.cy);
  await sleep(600);

  // Page: ctrl+wheel over the Page header / toolbar must not browser-zoom either.
  await evalExpr(pageSend, 'window.__step37Wheels.length = 0');
  for (const [x, y] of [[600, 28], [28, 300], [640, 400]]) {
    await mouseMove(pageSend, x, y);
    for (let i = 0; i < 3; i++) await wheel(pageSend, x, y, { dy: -40, modifiers: MOD.ctrl });
  }
  // Undo the Page zoom (only the canvas-point wheel zooms) so later steps start from the same view.
  for (let i = 0; i < 3; i++) await wheel(pageSend, 640, 400, { dy: 40, modifiers: MOD.ctrl });
  const pageVerdict = await evalExpr(pageSend, `(() => { const w = window.__step37Wheels.filter((e) => e.ctrlKey); return { total: w.length, notPrevented: w.filter((e) => !e.defaultPrevented).length, vv: window.visualViewport.scale }; })()`);
  assert(pageVerdict.total >= 9 && pageVerdict.notPrevented === 0 && pageVerdict.vv === 1, 'Page: ctrl+wheel anywhere must be prevented (no browser page zoom)', pageVerdict);
  console.log('    ✓ Page: ctrl+wheel over canvas / header / toolbar all prevented');
}

export async function runStep37Round5(pageSend, screenshotsDir, appRoot) {
  console.log('\n[E2E Step 37] Verifying PR #88 round 5 (#89 connector endpoint vs hover handles, #85 Mermaid side wheel, #89 Focus zoom isolation)...');
  await stepA(pageSend, screenshotsDir, appRoot);
  await stepB(pageSend, screenshotsDir, appRoot);
  await stepC(pageSend, screenshotsDir, appRoot);
  console.log('  ✓ Step 37 passed');
}
