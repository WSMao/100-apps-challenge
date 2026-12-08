/**
 * Real-Chrome CDP E2E: a Frame inside a Diagram behaves like a Frame on the Page (#97).
 * Real CDP mouse / keyboard input only (rules.md 9.1: no JS .click() / dispatchEvent). Every gesture is
 * first run on a Page Frame (the reference) and then on the same Frame inside a Diagram.
 */
import fs from 'node:fs';
import path from 'node:path';
import { sleep, evalExpr, clickAt, dblClickAt, dragMouse, dispatchKey } from './cdpHelpers.mjs';
import { decodePng, isCyan } from './pngPixels.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';

export function assert(cond, message, detail) {
  if (!cond) throw new Error(`${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
}

async function shot(pageSend, screenshotsDir, name) {
  if (!screenshotsDir) return;
  const ss = await pageSend('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(screenshotsDir, name), Buffer.from(ss.result.data, 'base64'));
  console.log(`  (real Chrome viewport screenshot: ${name})`);
}

/**
 * Fraction of the given client-space points that are cyan in a real screenshot (1px tolerance).
 * DOM presence of a guide / preview is NOT enough: it must actually be painted above the Frame.
 */
async function paintedCyanRatio(pageSend, points) {
  const ss = await pageSend('Page.captureScreenshot', { format: 'png' });
  const img = decodePng(Buffer.from(ss.result.data, 'base64'));
  let hit = 0;
  for (const [x, y] of points) {
    let ok = false;
    for (let dy = -1; dy <= 1 && !ok; dy++) for (let dx = -1; dx <= 1 && !ok; dx++) ok = isCyan(img.at(Math.round(x) + dx, Math.round(y) + dy));
    if (ok) hit++;
  }
  return points.length ? hit / points.length : 0;
}

/** Fresh Page holding one Diagram (900x600 at 100,80) whose Frame 'fF' (420x300 at 40,40) holds shapes a / b. */
export async function seedDiagramWithFrame(pageSend, title, extra = '') {
  const ids = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed(); s.setThemeMode('light');
      const pid = s.addPage(${JSON.stringify(title)}); s.setActivePage(pid);
      await sleep(150);
      const st = ${STORE}.getState();
      const diagId = st.addNode({ type: 'diagram', position: { x: 100, y: 80 }, width: 900, height: 600, locked: false,
        data: { label: 'D', title: 'D', locked: false } });
      const f = st.addDiagramInnerNode(diagId, { id: 'fF', type: 'frame', position: { x: 40, y: 40 }, width: 420, height: 300, data: { label: 'Core', title: 'Core' } });
      const a = ${STORE}.getState().addDiagramInnerNode(diagId, { id: 'fa', type: 'shape', parentId: f, position: { x: 30, y: 80 }, width: 100, height: 50, data: { label: 'A' } });
      const b = ${STORE}.getState().addDiagramInnerNode(diagId, { id: 'fb', type: 'shape', parentId: f, position: { x: 250, y: 150 }, width: 100, height: 50, data: { label: 'B' } });
      ${extra}
      ${STORE}.getState().setDiagramViewport(diagId, { x: 0, y: 0, zoom: 1 });
      ${STORE}.getState().setSelectedNodes([]);
      await sleep(350);
      return { diagId, f, a, b };
    })()`
  );
  assert(ids?.diagId, 'Failed to seed Diagram Frame fixtures', ids);
  return ids;
}

/** Screen point of an absolute Diagram world coordinate. */
export const worldToClient = (pageSend, x, y) =>
  evalExpr(
    pageSend,
    `(() => { const el = document.querySelector('[data-diagram-world]'); const r = el.getBoundingClientRect();
      const sc = el.offsetWidth ? r.width / el.offsetWidth : 1;
      return { x: Math.round(r.left + ${x} * sc), y: Math.round(r.top + ${y} * sc) }; })()`
  );

export const readDiagram = (pageSend, diagId) =>
  evalExpr(pageSend, `(() => { const d = ${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram;
    return { nodes: d.nodes.map((n) => ({ id: n.id, type: n.type, parentId: n.parentId ?? null, x: n.position.x, y: n.position.y,
      w: n.width, h: n.height, locked: Boolean(n.locked), z: n.zIndex ?? null, data: n.data })), edges: d.edges.map((e) => ({ id: e.id, source: e.source, target: e.target })) }; })()`);

/** Page reference: a Frame (360x260) on the Page; returns its screen rect. */
export async function seedPageFrame(pageSend, title) {
  const info = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed(); s.setThemeMode('light');
      const pid = s.addPage(${JSON.stringify(title)}); s.setActivePage(pid);
      await sleep(200);
      const id = ${STORE}.getState().addNode({ type: 'frame', position: { x: 300, y: 200 }, width: 420, height: 300, data: { label: 'Core', title: 'Core' } });
      ${STORE}.getState().setSelectedNodes([]);
      await sleep(350);
      const r = document.querySelector("[data-testid='frame-node-" + id + "']").getBoundingClientRect();
      return { id, left: r.left, top: r.top, width: r.width, height: r.height };
    })()`
  );
  assert(info?.id, 'Failed to seed Page Frame', info);
  return info;
}

// -------------------------------------------------------------------------------------------------
// Step 44: add a node directly inside a Frame (double-click / palette tool on the empty Frame body)
// -------------------------------------------------------------------------------------------------
export async function runStep44FrameAddNode(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 44] Adding a node directly inside a Frame: Page reference, then Diagram (#97)...');

  // Page reference: double-click the empty Frame body spawns a node there
  const pf = await seedPageFrame(pageSend, 'Frame add node Page');
  const before = await evalExpr(pageSend, `Object.keys(${STORE}.getState().nodes).length`);
  await dblClickAt(pageSend, pf.left + pf.width / 2, pf.top + pf.height * 0.7);
  await sleep(300);
  const afterPage = await evalExpr(pageSend, `Object.keys(${STORE}.getState().nodes).length`);
  assert(afterPage === before + 1, 'Page reference: double-click on the Frame body adds a node', { before, afterPage });

  // Diagram: double-click the empty Frame body
  const { diagId } = await seedDiagramWithFrame(pageSend, 'Frame add node Diagram');
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}])`);
  await sleep(150);
  const p = await worldToClient(pageSend, 40 + 210, 40 + 230); // empty lower part of the Frame, clear of A / B
  await dblClickAt(pageSend, p.x, p.y);
  await sleep(350);
  let d = await readDiagram(pageSend, diagId);
  assert(d.nodes.length === 4, 'Diagram: double-click on the Frame body adds a node (not a title edit)', d.nodes.map((n) => n.id));
  const created = d.nodes.find((n) => !['fF', 'fa', 'fb'].includes(n.id));
  const abs = created.parentId === 'fF' ? { x: created.x + 40, y: created.y + 40 } : { x: created.x, y: created.y };
  assert(abs.x > 40 && abs.x < 460 && abs.y > 40 && abs.y < 340, 'The new node sits inside the Frame outline', { created, abs });
  const frameNow = d.nodes.find((n) => n.id === 'fF');
  assert(!frameNow.data.editing, 'Frame title is not in edit mode');
  await shot(pageSend, screenshotsDir, '44_diagram_frame_add_node.png');

  // Palette placement: pick the Shape tool, click the empty Frame body
  const hostId = (await seedDiagramWithFrame(pageSend, 'Frame add node palette')).diagId;
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(hostId)}]); ${STORE}.getState().setToolMode('shape')`);
  await sleep(100);
  const q = await worldToClient(pageSend, 40 + 300, 40 + 240);
  await clickAt(pageSend, q.x, q.y);
  await sleep(300);
  d = await readDiagram(pageSend, hostId);
  assert(d.nodes.length === 4, 'Diagram: the Shape tool click on the Frame body places a node', d.nodes.map((n) => n.id));
  console.log('  ✓ A node can be added directly inside a Diagram Frame (double-click and palette tool), same as the Page');
}

// -------------------------------------------------------------------------------------------------
// Step 45: alignment guides while dragging a node inside a Frame
// -------------------------------------------------------------------------------------------------
export async function runStep45FrameDragGuides(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 45] Alignment guides while dragging a node inside a Frame (#97)...');
  const { diagId } = await seedDiagramWithFrame(pageSend, 'Frame guides');
  // select the Diagram host first (real click on its empty area is not needed: set the host selection)
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}])`);
  // B centre is (40+250+50, 40+150+25) = (340, 215); A centre is (120, 145).
  const from = await worldToClient(pageSend, 340, 215);
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x, y: from.y, button: 'none', buttons: 0 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: from.x, y: from.y, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(40);
  // drag so that B's centre row is ~2px off A's centre row (y=145): inside the snap threshold
  const to = { x: from.x - 60, y: from.y - 70 + 2 };
  for (let i = 1; i <= 8; i++) {
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: Math.round(from.x + ((to.x - from.x) * i) / 8),
      y: Math.round(from.y + ((to.y - from.y) * i) / 8),
      button: 'left',
      buttons: 1,
    });
    await sleep(30);
  }
  const pts = await evalExpr(
    pageSend,
    `(() => { const out = []; for (const l of document.querySelectorAll('[data-diagram-world] svg line[stroke="#06b6d4"]')) {
      const m = l.getScreenCTM(); const x1 = +l.getAttribute('x1'), y1 = +l.getAttribute('y1'), x2 = +l.getAttribute('x2'), y2 = +l.getAttribute('y2');
      for (let i = 0; i <= 40; i++) { const t = i / 40; const x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
        out.push([m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]); } } return out; })()`
  );
  const guides = pts.length ? await paintedCyanRatio(pageSend, pts) : 0;
  await shot(pageSend, screenshotsDir, '45_diagram_frame_drag_guides.png');
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: to.x, y: to.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(200);
  assert(guides > 0.25, 'Dragging a Frame child paints alignment guide lines (visible in the real screenshot)', { domPoints: pts.length, paintedRatio: guides });
  console.log(`  ✓ Alignment guides painted while dragging inside a Frame (cyan on ${(guides * 100).toFixed(0)}% of the guide pixels)`);
}

// -------------------------------------------------------------------------------------------------
// Step 46: Connector preview line while connecting nodes inside a Frame
// -------------------------------------------------------------------------------------------------
export async function runStep46FrameConnectPreview(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 46] Connector preview while connecting Frame children (#97)...');
  const { diagId } = await seedDiagramWithFrame(pageSend, 'Frame connect preview');
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}])`);
  // hover A then drag from its right `+` handle (right edge midpoint: abs x = 40+30+100, y = 40+80+25)
  const mid = await worldToClient(pageSend, 120, 145);
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mid.x, y: mid.y, button: 'none', buttons: 0 });
  await sleep(150);
  const handle = await evalExpr(
    pageSend,
    `(() => { const el = document.querySelector("[data-testid='diagram-inner-plus-fa-right']");
      if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
  );
  assert(handle, 'A hover shows the right + handle on a Frame child');
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: handle.x, y: handle.y, button: 'none', buttons: 0 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: handle.x, y: handle.y, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(40);
  const target = await worldToClient(pageSend, 300, 190);
  const steps = 10;
  let sawPreview = false;
  for (let i = 1; i <= steps; i++) {
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: Math.round(handle.x + ((target.x - handle.x) * i) / steps),
      y: Math.round(handle.y + ((target.y - handle.y) * i) / steps),
      button: 'left',
      buttons: 1,
    });
    await sleep(40);
  }
  const pts = await evalExpr(
    pageSend,
    `(() => { const p = document.querySelector("[data-testid='diagram-connect-preview']"); if (!p) return [];
      const m = p.getScreenCTM(); const L = p.getTotalLength(); const out = [];
      for (let i = 0; i <= 60; i++) { const q = p.getPointAtLength((L * i) / 60); out.push([m.a * q.x + m.c * q.y + m.e, m.b * q.x + m.d * q.y + m.f]); }
      return out; })()`
  );
  const preview = pts.length ? await paintedCyanRatio(pageSend, pts) : 0;
  sawPreview = preview > 0.25;
  await shot(pageSend, screenshotsDir, '46_diagram_frame_connect_preview.png');
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: target.x, y: target.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(250);
  assert(sawPreview, 'A preview line is painted (visible in the real screenshot) while connecting from a Frame child', { preview });
  const d = await readDiagram(pageSend, diagId);
  assert(d.edges.some((e) => e.source === 'fa' && e.target === 'fb'), 'Releasing on the other Frame child creates the Connector', d.edges);
  console.log('  ✓ Connector preview line is shown while connecting nodes inside a Frame, and the Connector is created');
}

// -------------------------------------------------------------------------------------------------
// Step 47: marquee selection from inside a Frame body (only the title bar / border selects the Frame)
// -------------------------------------------------------------------------------------------------
export async function runStep47FrameMarquee(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 47] Left-button marquee starting on a Frame body (#97)...');
  const { diagId } = await seedDiagramWithFrame(pageSend, 'Frame marquee');
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}])`);
  const sel = () =>
    evalExpr(pageSend, `(() => { const a = ${STORE}.getState().activeDiagramSelection; return a ? a.nodeIds.slice().sort() : []; })()`);

  // plain click on the Frame body does not select the Frame
  const body = await worldToClient(pageSend, 40 + 210, 40 + 250);
  await clickAt(pageSend, body.x, body.y);
  await sleep(150);
  let ids = await sel();
  assert(!ids.includes('fF'), 'Clicking the Frame body does not select the Frame', ids);

  // marquee: drag from the Frame body (empty area, below A / B region start) around A only
  const s = await worldToClient(pageSend, 40 + 10, 40 + 60);
  const e = await worldToClient(pageSend, 40 + 150, 40 + 160);
  await dragMouse(pageSend, { startX: s.x, startY: s.y, endX: e.x, endY: e.y, steps: 8 });
  await sleep(200);
  ids = await sel();
  assert(ids.length === 1 && ids[0] === 'fa', 'A marquee started on the Frame body selects the enclosed child only', ids);
  await shot(pageSend, screenshotsDir, '47_diagram_frame_marquee.png');

  // the Frame title bar still selects the Frame
  const title = await worldToClient(pageSend, 40 + 60, 40 + 20);
  await clickAt(pageSend, title.x, title.y);
  await sleep(150);
  ids = await sel();
  assert(ids.length === 1 && ids[0] === 'fF', 'Clicking the Frame title bar selects the Frame', ids);
  console.log('  ✓ Marquee works over a Frame body; only the title bar selects the Frame');
}

// -------------------------------------------------------------------------------------------------
// Step 48: Frame title text-align (left / right) in a Diagram
// -------------------------------------------------------------------------------------------------
export async function runStep48FrameTitleAlign(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 48] Frame title text alignment left / right in a Diagram (#97)...');
  const { diagId } = await seedDiagramWithFrame(pageSend, 'Frame title align');
  // room above the Frame for its Floating Action Bar (otherwise the bar opens below and its menu leaves the viewport)
  await evalExpr(pageSend, `${STORE}.getState().setDiagramViewport(${JSON.stringify(diagId)}, { x: 0, y: 100, zoom: 1 })`);
  await sleep(250);
  const titleRect = () =>
    evalExpr(
      pageSend,
      `(() => { const f = document.querySelector("[data-testid='diagram-inner-frame-fF']");
        const span = f.querySelector('span'); const fr = f.getBoundingClientRect(); const sr = span.getBoundingClientRect();
        const range = document.createRange(); range.selectNodeContents(span); const tr = range.getBoundingClientRect();
        return { frameLeft: fr.left, frameRight: fr.right, textLeft: tr.left, textRight: tr.right }; })()`
    );
  const pickAlign = async (align) => {
    const t = await worldToClient(pageSend, 40 + 120, 40 + 20);
    await clickAt(pageSend, t.x, t.y);
    await sleep(200);
    const open = await evalExpr(pageSend, `(() => { const el = document.querySelector("[data-testid='action-style-text']"); if (!el) return null;
      const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    assert(open, 'Floating Action Bar offers the text style menu for a Frame');
    const alreadyOpen = await evalExpr(pageSend, `Boolean(document.querySelector("[data-testid='text-align-${align}']"))`);
    if (!alreadyOpen) {
      await clickAt(pageSend, open.x, open.y);
      await sleep(200);
    }
    const btn = await evalExpr(
      pageSend,
      `(() => { const el = document.querySelector("[data-testid='text-align-${align}']");
        if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
    );
    assert(btn, `Floating Action Bar offers text-align ${align} for a Frame`);
    await clickAt(pageSend, btn.x, btn.y);
    await sleep(250);
  };
  await pickAlign('right');
  let r = await titleRect();
  assert(r.frameRight - r.textRight < 70 && r.textLeft - r.frameLeft > 120, 'Right-aligned Frame title sits at the right of the header', { r, stored: (await readDiagram(pageSend, diagId)).nodes.find((n) => n.id === 'fF').data });
  await shot(pageSend, screenshotsDir, '48_diagram_frame_title_right.png');
  await pickAlign('left');
  r = await titleRect();
  assert(r.textLeft - r.frameLeft < 60 && r.frameRight - r.textRight > 120, 'Left-aligned Frame title sits at the left of the header', r);
  const d = await readDiagram(pageSend, diagId);
  assert(d.nodes.find((n) => n.id === 'fF').data.textAlign === 'left', 'The Frame stores textAlign', d.nodes.find((n) => n.id === 'fF').data);
  console.log('  ✓ Frame title text alignment (right / left) takes effect in a Diagram');
}

const rectCenter = (pageSend, selector) =>
  evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
  );

// -------------------------------------------------------------------------------------------------
// Step 49: Frame title edit (double-click the title bar) stores the title and reaches Mermaid
// -------------------------------------------------------------------------------------------------
export async function runStep49FrameTitleEdit(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 49] Editing a Frame title in a Diagram: header, stored title and Mermaid (#97)...');
  const { diagId } = await seedDiagramWithFrame(pageSend, 'Frame title edit');
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}])`);
  await sleep(150);
  const t = await worldToClient(pageSend, 40 + 120, 40 + 20);
  await dblClickAt(pageSend, t.x, t.y);
  await sleep(250);
  const input = await rectCenter(pageSend, "[data-testid='diagram-inner-label-input']");
  assert(input, 'Double-clicking the Frame title bar opens the title editor');
  await pageSend('Input.insertText', { text: 'Renamed Frame' });
  await sleep(80);
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13 });
  await sleep(300);
  const shown = await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-inner-frame-fF']").innerText`);
  const d = await readDiagram(pageSend, diagId);
  const f = d.nodes.find((n) => n.id === 'fF');
  const code = await evalExpr(pageSend, `${STORE}.getState().syncDiagramCanvasToMermaid(${JSON.stringify(diagId)})`);
  assert(shown.includes('Renamed Frame'), 'The Frame header shows the new title', { shown, data: f.data });
  assert(f.data.title === 'Renamed Frame' && f.data.label === 'Renamed Frame', 'Both title and label hold the new title (Page parity)', f.data);
  assert(code.includes('Renamed Frame'), 'The Mermaid subgraph carries the new title', code);
  await shot(pageSend, screenshotsDir, '49_diagram_frame_title_edit.png');
  console.log('  ✓ Frame title edit updates the header, title/label and the Mermaid subgraph');
}

// -------------------------------------------------------------------------------------------------
// Step 50: Frame look and sizing match the Page Frame (selected style, header icon, min size)
// -------------------------------------------------------------------------------------------------
export async function runStep50FrameLookAndResize(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 50] Frame look (selected outline, header icon, default border) and resize limits vs the Page (#97)...');
  const css = (sel) =>
    evalExpr(
      pageSend,
      `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const c = getComputedStyle(el);
        const w = el.closest('[data-diagram-inner-id]');
        return { borderColor: c.borderTopColor, borderWidth: c.borderTopWidth, borderStyle: c.borderTopStyle,
          icon: Boolean(el.querySelector('svg.lucide-frame')), wrapperShadow: w ? getComputedStyle(w).boxShadow : 'none' }; })()`
    );

  // Page reference
  const pf = await seedPageFrame(pageSend, 'Frame look Page');
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(pf.id)}])`);
  await sleep(250);
  const pageLook = await css(`[data-testid='frame-node-${pf.id}']`);
  const seP = await rectCenter(pageSend, `[data-testid='frame-node-${pf.id}'] [data-testid='frame-resize-se']`);
  assert(seP, 'Page Frame shows its resize handle when selected');
  await dragMouse(pageSend, { startX: seP.x, startY: seP.y, endX: seP.x - 600, endY: seP.y - 500, steps: 10 });
  await sleep(300);
  const pageSize = await evalExpr(pageSend, `(() => { const n = ${STORE}.getState().nodes[${JSON.stringify(pf.id)}]; return { w: n.width, h: n.height }; })()`);

  // Diagram
  const { diagId } = await seedDiagramWithFrame(pageSend, 'Frame look Diagram');
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}])`);
  const t = await worldToClient(pageSend, 40 + 120, 40 + 20);
  await clickAt(pageSend, t.x, t.y);
  await sleep(250);
  const diagLook = await css(`[data-testid='diagram-inner-frame-fF']`);
  assert(diagLook.borderColor === pageLook.borderColor, 'A selected Diagram Frame is outlined like the Page Frame', { diagLook, pageLook });
  assert(diagLook.borderWidth === pageLook.borderWidth && diagLook.borderStyle === pageLook.borderStyle, 'Default border width / style match the Page', { diagLook, pageLook });
  assert(diagLook.icon === pageLook.icon, 'The Frame header icon is shown like on the Page', { diagLook, pageLook });
  assert(diagLook.wrapperShadow === 'none', 'No extra object ring around the Diagram Frame (its own outline is the selection)', diagLook);
  await shot(pageSend, screenshotsDir, '50_diagram_frame_selected_look.png');

  const seD = await rectCenter(pageSend, `[data-testid='diagram-inner-node-fF'] [data-testid='diagram-inner-resize-se']`);
  assert(seD, 'Diagram Frame shows its resize handle when selected');
  await dragMouse(pageSend, { startX: seD.x, startY: seD.y, endX: seD.x - 600, endY: seD.y - 500, steps: 10 });
  await sleep(300);
  const d = await readDiagram(pageSend, diagId);
  const f = d.nodes.find((n) => n.id === 'fF');
  assert(f.w === pageSize.w && f.h === pageSize.h, 'Shrinking a Diagram Frame stops at the same minimum size as the Page', { diagram: { w: f.w, h: f.h }, page: pageSize });
  console.log(`  ✓ Frame selected outline, header icon, default border and minimum size (${pageSize.w}x${pageSize.h}) match the Page`);
}

// -------------------------------------------------------------------------------------------------
// Step 51: transparent Frame style honoured, Delete keeps children, Undo restores
// -------------------------------------------------------------------------------------------------
export async function runStep51FrameStyleDeleteUndo(pageSend) {
  console.log('\n[E2E Step 51] Frame transparent style, Delete keeps children, Undo restores (#97)...');
  const pf = await seedPageFrame(pageSend, 'Frame style Page');
  await evalExpr(pageSend, `${STORE}.getState().updateNodeData(${JSON.stringify(pf.id)}, { backgroundColor: 'transparent' })`);
  await sleep(250);
  const pageBg = await evalExpr(pageSend, `getComputedStyle(document.querySelector("[data-testid='frame-node-${pf.id}']")).backgroundColor`);

  const { diagId } = await seedDiagramWithFrame(pageSend, 'Frame style Diagram');
  await evalExpr(pageSend, `${STORE}.getState().updateDiagramInnerNode(${JSON.stringify(diagId)}, 'fF', { data: { backgroundColor: 'transparent' } })`);
  await sleep(250);
  const diagBg = await evalExpr(pageSend, `getComputedStyle(document.querySelector("[data-testid='diagram-inner-frame-fF']")).backgroundColor`);
  assert(diagBg === pageBg, 'A transparent Frame background stays transparent in the Diagram like on the Page', { diagBg, pageBg });

  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}])`);
  const t = await worldToClient(pageSend, 40 + 120, 40 + 20);
  await clickAt(pageSend, t.x, t.y);
  await sleep(200);
  await dispatchKey(pageSend, { key: 'Delete', code: 'Delete', keyCode: 46 });
  await sleep(300);
  let d = await readDiagram(pageSend, diagId);
  assert(!d.nodes.some((n) => n.id === 'fF'), 'Delete removes the Frame', d.nodes.map((n) => n.id));
  const a = d.nodes.find((n) => n.id === 'fa');
  assert(a && a.parentId === null && a.x === 70 && a.y === 120, 'Children survive at their absolute position', a);
  await dispatchKey(pageSend, { key: 'z', code: 'KeyZ', keyCode: 90, modifiers: 4 });
  await sleep(350);
  d = await readDiagram(pageSend, diagId);
  const a2 = d.nodes.find((n) => n.id === 'fa');
  assert(d.nodes.some((n) => n.id === 'fF') && a2?.parentId === 'fF' && a2.x === 30 && a2.y === 80, 'Undo restores the Frame and its children', d.nodes.map((n) => [n.id, n.parentId, n.x, n.y]));
  console.log('  ✓ Transparent Frame style, Delete keeps children, Undo restores the Frame with its children');
}

/** Steps 44-51 (#97), in order. */
export async function runDiagramFrameParitySuite(pageSend, screenshotsDir) {
  await runStep44FrameAddNode(pageSend, screenshotsDir);
  await runStep45FrameDragGuides(pageSend, screenshotsDir);
  await runStep46FrameConnectPreview(pageSend, screenshotsDir);
  await runStep47FrameMarquee(pageSend, screenshotsDir);
  await runStep48FrameTitleAlign(pageSend, screenshotsDir);
  await runStep49FrameTitleEdit(pageSend, screenshotsDir);
  await runStep50FrameLookAndResize(pageSend, screenshotsDir);
  await runStep51FrameStyleDeleteUndo(pageSend);
}
