/**
 * Real-Chrome CDP E2E (#99): node copy / paste. Real CDP keyboard (Meta+C / X / V / D / Z) and mouse input only
 * (rules.md 9.1: no JS .click() / dispatchEvent); the system clipboard is read / written through
 * `navigator.clipboard` (permissions granted with CDP `Browser.grantPermissions` by the runner).
 * Page, Diagram (Editing) and MindMap, plus the right-click menu.
 */
import fs from 'node:fs';
import path from 'node:path';
import { sleep, evalExpr, clickAt, dragMouse, dblClickAt, dispatchKey, pressModKey } from './cdpHelpers.mjs';
import { assert, seedDiagramWithFrame, worldToClient, readDiagram } from './diagramFrameParitySteps.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const KEY = { c: 67, v: 86, x: 88, d: 68, z: 90 };

/**
 * Polls `probe` (evaluated in Node) until it returns a truthy value; throws with `what` on timeout. Replaces
 * fixed sleeps: the clipboard read behind ⌘V is async and its latency varies with machine load (#114).
 */
const waitFor = async (probe, what, timeoutMs = 8000) => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await probe();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`Timed out after ${timeoutMs}ms waiting for: ${what}`);
    await sleep(25);
  }
};

/**
 * Presses ⌘+key, then waits for the app's own signal that the async clipboard operation has settled (the
 * store update of a paste lands only after navigator.clipboard.read() resolves) and for two animation frames,
 * so React has committed the resulting DOM before the caller measures it.
 */
const settle = (pageSend) =>
  evalExpr(
    pageSend,
    `(async () => { await window.__CREATIVE_NEURO_CLIPBOARD_IDLE__();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return true; })()`
  );
const press = async (pageSend, k) => {
  await pressModKey(pageSend, k, KEY[k]);
  await settle(pageSend);
};
const moveTo = (pageSend, x, y) =>
  pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(x), y: Math.round(y), button: 'none', buttons: 0 });

const readClip = (pageSend) => evalExpr(pageSend, 'navigator.clipboard.readText()');
const writeClip = (pageSend, text) => evalExpr(pageSend, `navigator.clipboard.writeText(${JSON.stringify(text)})`);
const CUSTOM_MIME = 'web application/x-creative-neuro-nodes+json';
/** The node payload of the system clipboard: its custom format (the readable text/plain is never JSON). */
const readPayload = async (pageSend) => {
  const text = await evalExpr(
    pageSend,
    `(async () => { const items = await navigator.clipboard.read();
      for (const it of items) if (it.types.includes(${JSON.stringify(CUSTOM_MIME)})) return await (await it.getType(${JSON.stringify(CUSTOM_MIME)})).text();
      return null; })()`
  );
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
const clipTypes = (pageSend) =>
  evalExpr(pageSend, `navigator.clipboard.read().then((items) => items.flatMap((i) => i.types))`);

const rectNow = (pageSend, selector) =>
  evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
        x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
  );
/** Rect of the element, waiting for it to be rendered (a fixed sleep after a store write is machine-speed dependent). */
const rect = (pageSend, selector) => waitFor(() => rectNow(pageSend, selector), `${selector} to be rendered`);
const pageNodeRect = (pageSend, id) => rect(pageSend, `.react-flow__node[data-id="${id}"]`);

const pageState = (pageSend) =>
  evalExpr(
    pageSend,
    `(() => { const s = ${STORE}.getState(); const p = s.pages[s.activePageId];
      return { nodes: p.nodeIds.map((id) => s.nodes[id]).filter(Boolean).map((n) => ({ id: n.id, type: n.type, label: n.data.label ?? n.data.title ?? '', parentId: n.parentId ?? null, x: n.position.x, y: n.position.y, src: n.data.src ?? null })),
        edges: p.edgeIds.map((id) => s.edges[id]).filter(Boolean).map((e) => ({ id: e.id, source: e.source, target: e.target, arrowEnd: e.data?.arrowEnd ?? null, sourceHandle: e.sourceHandle ?? null, targetHandle: e.targetHandle ?? null, edgeKind: e.data?.edgeKind ?? null })),
        selected: s.selectedNodeIds, editing: s.editingNodeId }; })()`
  );

async function shot(pageSend, screenshotsDir, name) {
  if (!screenshotsDir) return;
  const ss = await pageSend('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(screenshotsDir, name), Buffer.from(ss.result.data, 'base64'));
  console.log(`  (real Chrome viewport screenshot: ${name})`);
}

async function seedPage(pageSend, title) {
  const ids = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed(); s.setThemeMode('light');
      const pid = s.addPage(${JSON.stringify(title)}); s.setActivePage(pid);
      await sleep(250);
      const st = ${STORE}.getState();
      const a = st.addNode({ type: 'shape', position: { x: 300, y: 200 }, width: 140, height: 60, data: { label: 'Alpha' } });
      const b = ${STORE}.getState().addNode({ type: 'shape', position: { x: 600, y: 200 }, width: 140, height: 60, data: { label: 'Beta' } });
      ${STORE}.getState().addEdge({ source: a, target: b, type: 'smoothstep', data: { arrowEnd: true } });
      const g = ${STORE}.getState().addNode({ type: 'shape', position: { x: 300, y: 330 }, width: 140, height: 60, data: { label: 'Gamma' } });
      const fr = ${STORE}.getState().addNode({ type: 'frame', position: { x: 760, y: 330 }, width: 380, height: 240, data: { title: 'Box', label: 'Box' } });
      ${STORE}.getState().setSelectedNodes([]);
      await sleep(400);
      return { a, b, g, fr };
    })()`
  );
  assert(ids?.a && ids?.fr, 'Failed to seed Page fixtures', ids);
  return ids;
}

/** A point on empty Page canvas, clear of every seeded object. */
const emptyPoint = (pageSend) =>
  evalExpr(
    pageSend,
    `(() => { const r = document.querySelector('.react-flow').getBoundingClientRect();
      const boxes = [...document.querySelectorAll('.react-flow__node')].map((n) => n.getBoundingClientRect());
      const free = (x, y) => !boxes.some((b) => x >= b.left - 12 && x <= b.right + 12 && y >= b.top - 12 && y <= b.bottom + 12);
      // Hover decides the paste target, so the point must clear every object, embedded MindMap and Diagram too
      for (const fy of [0.82, 0.9, 0.72, 0.6]) for (const fx of [0.25, 0.4, 0.55, 0.7, 0.85, 0.1]) {
        const x = Math.round(r.left + r.width * fx), y = Math.round(r.top + r.height * fy);
        if (free(x, y)) return { x, y };
      }
      return { x: Math.round(r.left + r.width * 0.25), y: Math.round(r.top + r.height * 0.82) }; })()`
  );

export async function runStep54NodeCopyPaste(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 54] Node copy / paste (⌘C ⌘V ⌘X ⌘D) with the system clipboard: Page, Diagram, MindMap, right-click menu (#99)...');

  // navigator.clipboard only works in a focused document; headless Chrome has no real window focus
  await pageSend('Emulation.setFocusEmulationEnabled', { enabled: true });

  // ===================================== Page =====================================
  const ids = await seedPage(pageSend, 'Node clipboard Page');
  const base = await pageState(pageSend);

  // --- single node: ⌘C, then ⌘V at the mouse position ---
  const alpha = await pageNodeRect(pageSend, ids.a);
  await clickAt(pageSend, alpha.x, alpha.y);
  await sleep(200);
  assert((await pageState(pageSend)).selected.join() === ids.a, 'Page: a real click selects Alpha');
  await press(pageSend, 'c');
  const payload = await readPayload(pageSend);
  assert(payload?.kind === 'creative-neuro/nodes' && payload.version === 1, 'Page: ⌘C writes the versioned payload to the system clipboard', payload && { kind: payload.kind });
  assert(payload.nodes.length === 1 && payload.nodes[0].data.label === 'Alpha', 'Page: the payload carries the selected object', payload.nodes);
  assert((await readClip(pageSend)) === 'Alpha', 'Page: text/plain of the real system clipboard is the readable node text, not JSON', await readClip(pageSend));
  assert((await clipTypes(pageSend)).includes(CUSTOM_MIME), 'Page: the real Chrome clipboard carries the custom web format', await clipTypes(pageSend));

  const P1 = await emptyPoint(pageSend);
  await moveTo(pageSend, P1.x, P1.y);
  await sleep(100);
  await press(pageSend, 'v');
  let st = await pageState(pageSend);
  assert(st.nodes.length === base.nodes.length + 1, 'Page: ⌘V adds one object', { before: base.nodes.length, after: st.nodes.length });
  const pastedId = st.selected[0];
  assert(pastedId && pastedId !== ids.a, 'Page: the pasted object is selected', st.selected);
  const pr = await pageNodeRect(pageSend, pastedId);
  assert(Math.abs(pr.x - P1.x) <= 4 && Math.abs(pr.y - P1.y) <= 4, 'Page: the paste is centred on the mouse position', { pointer: P1, pasted: { x: pr.x, y: pr.y } });
  await shot(pageSend, screenshotsDir, '54_page_paste_at_mouse.png');

  await press(pageSend, 'z');
  st = await pageState(pageSend);
  assert(st.nodes.length === base.nodes.length && !st.nodes.some((n) => n.id === pastedId), 'Page: ONE ⌘Z removes the paste', st.nodes.length);

  // --- two nodes + their Connector: marquee, ⌘C, ⌘V => one Undo step ---
  const a2 = await pageNodeRect(pageSend, ids.a);
  const b2 = await pageNodeRect(pageSend, ids.b);
  await dragMouse(pageSend, { startX: a2.left - 40, startY: a2.top - 40, endX: b2.right + 40, endY: b2.bottom + 40, steps: 8 });
  await sleep(250);
  st = await pageState(pageSend);
  assert(st.selected.length === 2, 'Page: marquee selects Alpha and Beta', st.selected);
  await press(pageSend, 'c');
  const pair = await readPayload(pageSend);
  assert(pair.nodes.length === 2 && pair.edges.length === 1, 'Page: only the Connector with both ends selected is copied', { nodes: pair.nodes.length, edges: pair.edges.length });
  await moveTo(pageSend, P1.x, P1.y);
  await press(pageSend, 'v');
  st = await pageState(pageSend);
  assert(st.nodes.length === base.nodes.length + 2 && st.edges.length === base.edges.length + 1, 'Page: ⌘V pastes both objects and the Connector', { nodes: st.nodes.length, edges: st.edges.length });
  await press(pageSend, 'z');
  st = await pageState(pageSend);
  assert(st.nodes.length === base.nodes.length && st.edges.length === base.edges.length, 'Page: ONE ⌘Z removes the objects and the Connector together', { nodes: st.nodes.length, edges: st.edges.length });

  // --- ⌘X: copy + delete, one Undo restores ---
  const gamma = await pageNodeRect(pageSend, ids.g);
  await clickAt(pageSend, gamma.x, gamma.y);
  await sleep(200);
  await press(pageSend, 'x');
  st = await pageState(pageSend);
  assert(!st.nodes.some((n) => n.id === ids.g), 'Page: ⌘X removes the selection', st.nodes.map((n) => n.id));
  assert((await readPayload(pageSend))?.nodes?.[0]?.data?.label === 'Gamma', 'Page: ⌘X put the object on the clipboard');
  await press(pageSend, 'z');
  st = await pageState(pageSend);
  assert(st.nodes.some((n) => n.id === ids.g), 'Page: ONE ⌘Z restores the cut object', st.nodes.map((n) => n.id));

  // --- ⌘D: duplicate beside the original, leaves the clipboard alone ---
  await writeClip(pageSend, 'sentinel-for-duplicate');
  const gamma2 = await pageNodeRect(pageSend, ids.g);
  await clickAt(pageSend, gamma2.x, gamma2.y);
  await sleep(200);
  await press(pageSend, 'd');
  st = await pageState(pageSend);
  assert(st.nodes.length === base.nodes.length + 1 && st.selected.length === 1 && st.selected[0] !== ids.g, 'Page: ⌘D duplicates and selects the copy', { n: st.nodes.length, sel: st.selected });
  assert((await readClip(pageSend)) === 'sentinel-for-duplicate', 'Page: ⌘D does not touch the system clipboard');
  await press(pageSend, 'z');
  st = await pageState(pageSend);
  assert(st.nodes.length === base.nodes.length, 'Page: ONE ⌘Z removes the duplicate', st.nodes.length);

  // --- ⌘D on a Frame: a sibling copy 24px away, never a child of its own original ---
  const dupHeader = await rect(pageSend, `[data-testid='frame-node-${ids.fr}'] [data-testid='frame-header-bar']`);
  await clickAt(pageSend, dupHeader.left + 12, dupHeader.y);
  await sleep(250);
  st = await pageState(pageSend);
  assert(st.selected.join() === ids.fr, 'Page: clicking the Frame header selects the Frame before ⌘D', st.selected);
  const frameBefore = await evalExpr(pageSend, `${STORE}.getState().nodes[${JSON.stringify(ids.fr)}].position`);
  await press(pageSend, 'd');
  st = await pageState(pageSend);
  const frameCopy = st.nodes.find((n) => n.id === st.selected[0]);
  assert(st.selected.length === 1 && frameCopy?.type === 'frame' && frameCopy.id !== ids.fr, 'Page: ⌘D on a Frame selects a new Frame', st.selected);
  assert(frameCopy.parentId === null, 'Page: the duplicated Frame is NOT a child of its own original', frameCopy);
  const copyPos = await evalExpr(pageSend, `${STORE}.getState().nodes[${JSON.stringify(frameCopy.id)}].position`);
  assert(copyPos.x === frameBefore.x + 24 && copyPos.y === frameBefore.y + 24, 'Page: the duplicated Frame sits 24px away from the original', { frameBefore, copyPos });
  await press(pageSend, 'z');
  st = await pageState(pageSend);
  assert(!st.nodes.some((n) => n.id === frameCopy.id), 'Page: ONE ⌘Z removes the duplicated Frame', st.nodes.length);

  // --- paste onto an expanded Frame => child of the Frame ---
  await clickAt(pageSend, gamma2.x, gamma2.y);
  await sleep(200);
  await press(pageSend, 'c');
  const frameBody = await pageNodeRect(pageSend, ids.fr);
  await moveTo(pageSend, frameBody.x, frameBody.y + frameBody.height * 0.2);
  await sleep(100);
  await press(pageSend, 'v');
  st = await pageState(pageSend);
  const inFrame = st.nodes.find((n) => n.id === st.selected[0]);
  assert(inFrame && inFrame.parentId === ids.fr && inFrame.label === 'Gamma', 'Page: a paste whose point lands on an expanded Frame becomes its child', inFrame);
  await shot(pageSend, screenshotsDir, '54_page_paste_into_frame.png');
  // ⌘D on an object inside a Frame keeps the copy in that Frame
  await press(pageSend, 'd');
  st = await pageState(pageSend);
  const kidCopy = st.nodes.find((n) => n.id === st.selected[0]);
  assert(kidCopy && kidCopy.id !== inFrame.id && kidCopy.parentId === ids.fr, 'Page: ⌘D on an object inside a Frame keeps the copy in the same Frame', kidCopy);
  await press(pageSend, 'z');


  // --- copying the Frame includes its descendants ---
  const frameHeader = await rect(pageSend, `[data-testid='frame-node-${ids.fr}'] [data-testid='frame-header-bar']`);
  await clickAt(pageSend, frameHeader.left + 12, frameHeader.y);
  await sleep(200);
  st = await pageState(pageSend);
  assert(st.selected.join() === ids.fr, 'Page: clicking the Frame header selects the Frame', st.selected);
  await press(pageSend, 'c');
  const framed = await readPayload(pageSend);
  assert(framed.nodes.length === 2 && framed.nodes.some((n) => n.type === 'frame'), 'Page: the Frame copy includes its descendants', framed.nodes.map((n) => n.type));

  // --- a multi-root paste whose point lands on an expanded Frame: EVERY root joins it, one Undo removes all ---
  const a4 = await pageNodeRect(pageSend, ids.a);
  const b4 = await pageNodeRect(pageSend, ids.b);
  await dragMouse(pageSend, { startX: a4.left - 40, startY: a4.top - 40, endX: b4.right + 40, endY: b4.bottom + 40, steps: 8 });
  await sleep(250);
  await press(pageSend, 'c');
  const beforeMulti = await pageState(pageSend);
  const frameRect2 = await pageNodeRect(pageSend, ids.fr);
  await moveTo(pageSend, frameRect2.x, frameRect2.y + frameRect2.height * 0.2);
  await sleep(100);
  await press(pageSend, 'v');
  st = await pageState(pageSend);
  const multi = st.selected.map((id) => st.nodes.find((n) => n.id === id));
  assert(multi.length === 2 && multi.every((n) => n && n.parentId === ids.fr), 'Page: every root of a multi-root paste becomes a child of the Frame under the paste point', multi);
  await press(pageSend, 'z');
  st = await pageState(pageSend);
  assert(st.nodes.length === beforeMulti.nodes.length, 'Page: ONE ⌘Z removes the whole multi-root paste', st.nodes.length);
  // the same two objects pasted onto empty canvas stay at the root
  await moveTo(pageSend, P1.x, P1.y);
  await press(pageSend, 'v');
  st = await pageState(pageSend);
  assert(st.selected.every((id) => st.nodes.find((n) => n.id === id)?.parentId === null), 'Page: a paste point outside every Frame adopts nothing', st.selected);
  await press(pageSend, 'z');

  // --- foreign clipboard text is no node payload: since #100 it becomes a Text node (Step 55 covers it in depth) ---
  await writeClip(pageSend, 'hello, this is not a node');
  const before = (await pageState(pageSend)).nodes.length;
  await moveTo(pageSend, P1.x, P1.y);
  await press(pageSend, 'v');
  st = await pageState(pageSend);
  assert(st.nodes.length === before + 1 && st.nodes.find((n) => n.id === st.selected[0])?.type === 'text', 'Page: foreign clipboard text is pasted as a Text node by ⌘V (#100)');
  await press(pageSend, 'z');
  assert((await pageState(pageSend)).nodes.length === before, 'Page: ONE ⌘Z removes the foreign-text paste');

  // --- a selected Shape + ⌘V: node payload => a NEW node, the Shape's text untouched; external text leaves it alone ---
  const alphaSel = await pageNodeRect(pageSend, ids.a);
  await clickAt(pageSend, alphaSel.x, alphaSel.y);
  await sleep(200);
  await press(pageSend, 'c');
  const betaSel = await pageNodeRect(pageSend, ids.b);
  await clickAt(pageSend, betaSel.x, betaSel.y);
  await sleep(200);
  const labelOf = (state, id) => state.nodes.find((n) => n.id === id)?.label;
  const preShape = await pageState(pageSend);
  assert(preShape.selected.join() === ids.b && preShape.editing === null, 'Page: a real click selects Beta without editing it', preShape.selected);
  await press(pageSend, 'v');
  st = await pageState(pageSend);
  assert(st.nodes.length === preShape.nodes.length + 1 && st.nodes.find((n) => n.id === st.selected[0])?.label === 'Alpha', 'Page: ⌘V with a Shape selected pastes the node payload as a NEW node', { before: preShape.nodes.length, after: st.nodes.length });
  assert(labelOf(st, ids.b) === 'Beta', 'Page: the selected Shape keeps its own text', labelOf(st, ids.b));
  await press(pageSend, 'z');
  await clickAt(pageSend, betaSel.x, betaSel.y);
  await sleep(200);
  await writeClip(pageSend, 'external plain text');
  await press(pageSend, 'v');
  st = await pageState(pageSend);
  assert(st.nodes.length === preShape.nodes.length && labelOf(st, ids.b) === 'external plain text', 'Page: external plain text with a Shape selected adds no node and replaces the Shape text (#100)', { n: st.nodes.length, label: labelOf(st, ids.b) });
  await press(pageSend, 'z');
  assert(labelOf(await pageState(pageSend), ids.b) === 'Beta', 'Page: ONE ⌘Z restores the replaced text');

  // --- typing is never intercepted ---
  await writeClip(pageSend, JSON.stringify(framed));
  const alpha3 = await pageNodeRect(pageSend, ids.a);
  await dblClickAt(pageSend, alpha3.x, alpha3.y);
  await sleep(300);
  assert((await pageState(pageSend)).editing === ids.a, 'Page: double-click starts inline text editing');
  const sentinel = 'sentinel-typing';
  await writeClip(pageSend, sentinel);
  const nBefore = (await pageState(pageSend)).nodes.length;
  await press(pageSend, 'c');
  await press(pageSend, 'v');
  await press(pageSend, 'x');
  await press(pageSend, 'd');
  st = await pageState(pageSend);
  assert(st.nodes.length === nBefore && st.editing === ids.a, 'Page: ⌘C/⌘V/⌘X/⌘D while editing text are not intercepted', { n: st.nodes.length, editing: st.editing });
  assert((await readClip(pageSend)) === sentinel, 'Page: ⌘C while editing text leaves the system clipboard untouched');
  await dispatchKey(pageSend, { key: 'Escape', code: 'Escape', keyCode: 27 });
  await sleep(200);

  // --- right-click menu: Copy on a node, Paste on empty canvas ---
  const beta = await pageNodeRect(pageSend, ids.b);
  await clickAt(pageSend, beta.x, beta.y, 'right');
  await sleep(350);
  const copyItem = await rect(pageSend, "[data-testid='context-copy']");
  assert(copyItem, 'Page: the node context menu offers Copy');
  await clickAt(pageSend, copyItem.x, copyItem.y);
  await settle(pageSend);
  assert((await readPayload(pageSend))?.nodes?.[0]?.data?.label === 'Beta', 'Page: menu Copy writes the right-clicked object');
  const P2 = { x: P1.x + 160, y: P1.y - 40 };
  const nMenu = (await pageState(pageSend)).nodes.length;
  await clickAt(pageSend, P2.x, P2.y, 'right');
  await sleep(350);
  const pasteItem = await rect(pageSend, "[data-testid='context-paste']");
  assert(pasteItem, 'Page: the canvas context menu offers Paste');
  await clickAt(pageSend, pasteItem.x, pasteItem.y);
  await settle(pageSend);
  st = await pageState(pageSend);
  assert(st.nodes.length === nMenu + 1, 'Page: menu Paste adds the object', { before: nMenu, after: st.nodes.length });
  const menuPasted = await pageNodeRect(pageSend, st.selected[0]);
  assert(Math.abs(menuPasted.x - P2.x) <= 4 && Math.abs(menuPasted.y - P2.y) <= 4, 'Page: menu Paste lands where the menu was opened', { menu: P2, pasted: { x: menuPasted.x, y: menuPasted.y } });
  console.log('  ✓ Page: ⌘C / ⌘V at the mouse, Connector filtering, single-step Undo, ⌘X, ⌘D, Frame child / descendants, foreign text becomes a Text node, typing not intercepted, right-click Copy / Paste');

  // ===================================== Diagram (Editing) =====================================
  const { diagId } = await seedDiagramWithFrame(pageSend, 'Node clipboard Diagram');
  await evalExpr(pageSend, `${STORE}.getState().setDiagramMode(${JSON.stringify(diagId)}, 'editing'); ${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}])`);
  await sleep(300);
  const faRect = await rect(pageSend, "[data-testid='diagram-inner-node-fa']");
  await clickAt(pageSend, faRect.x, faRect.y);
  await sleep(250);
  assert(
    (await evalExpr(pageSend, `${STORE}.getState().activeDiagramSelection?.nodeIds?.join()`)) === 'fa',
    'Diagram: a real click selects the inner object'
  );
  await press(pageSend, 'c');
  const dClip = await readPayload(pageSend);
  assert(dClip?.nodes?.length === 1 && dClip.nodes[0].data.label === 'A', 'Diagram: ⌘C copies the inner object', dClip && dClip.nodes.map((n) => n.data.label));

  const dBefore = await readDiagram(pageSend, diagId);
  const dp = await worldToClient(pageSend, 640, 460); // outside the Frame
  await moveTo(pageSend, dp.x, dp.y);
  await sleep(100);
  await press(pageSend, 'v');
  let d = await readDiagram(pageSend, diagId);
  assert(d.nodes.length === dBefore.nodes.length + 1, 'Diagram: ⌘V adds one inner object', { before: dBefore.nodes.length, after: d.nodes.length });
  const dNew = d.nodes.find((n) => !dBefore.nodes.some((o) => o.id === n.id));
  assert(dNew.parentId === null, 'Diagram: a paste outside every Frame stays at the root', dNew);
  const centre = await worldToClient(pageSend, dNew.x + dNew.w / 2, dNew.y + dNew.h / 2);
  assert(Math.abs(centre.x - dp.x) <= 4 && Math.abs(centre.y - dp.y) <= 4, 'Diagram: the paste is centred on the mouse position', { pointer: dp, centre });
  assert(dNew.data.mermaidId && !dBefore.nodes.some((o) => o.data.mermaidId === dNew.data.mermaidId), 'Diagram: the paste gets a fresh Mermaid ID', dNew.data.mermaidId);
  await press(pageSend, 'z');
  d = await readDiagram(pageSend, diagId);
  assert(d.nodes.length === dBefore.nodes.length, 'Diagram: ONE ⌘Z removes the paste', d.nodes.length);

  const inside = await worldToClient(pageSend, 40 + 210, 40 + 230); // empty body of the Frame
  await moveTo(pageSend, inside.x, inside.y);
  await sleep(100);
  await press(pageSend, 'v');
  d = await readDiagram(pageSend, diagId);
  const dChild = d.nodes.find((n) => !dBefore.nodes.some((o) => o.id === n.id));
  assert(dChild && dChild.parentId === 'fF', 'Diagram: a paste whose point lands on an expanded Frame becomes its child', dChild);
  await shot(pageSend, screenshotsDir, '54_diagram_paste_into_frame.png');
  await press(pageSend, 'z');

  // ⌘X inside the Diagram, one Undo restores
  const faRect2 = await rect(pageSend, "[data-testid='diagram-inner-node-fa']");
  await clickAt(pageSend, faRect2.x, faRect2.y);
  await sleep(250);
  await press(pageSend, 'x');
  d = await readDiagram(pageSend, diagId);
  assert(!d.nodes.some((n) => n.id === 'fa'), 'Diagram: ⌘X removes the inner object', d.nodes.map((n) => n.id));
  await press(pageSend, 'z');
  d = await readDiagram(pageSend, diagId);
  assert(d.nodes.some((n) => n.id === 'fa'), 'Diagram: ONE ⌘Z restores the cut object', d.nodes.map((n) => n.id));

  // right-click menu inside the Diagram: Copy
  const fbRect = await rect(pageSend, "[data-testid='diagram-inner-node-fb']");
  await clickAt(pageSend, fbRect.x, fbRect.y, 'right');
  await sleep(400);
  const dCopy = await rect(pageSend, "[data-testid='context-copy']");
  assert(dCopy, 'Diagram: the inner-object context menu offers Copy');
  await clickAt(pageSend, dCopy.x, dCopy.y);
  await settle(pageSend);
  assert((await readPayload(pageSend))?.nodes?.[0]?.data?.label === 'B', 'Diagram: menu Copy writes the right-clicked inner object');

  // Typing inside the Mermaid CodeMirror editor is never intercepted
  await evalExpr(pageSend, `${STORE}.getState().setDiagramMermaidPanelOpen(${JSON.stringify(diagId)}, true)`);
  await sleep(600);
  const cm = await rect(pageSend, '.cm-content');
  assert(cm, 'Diagram: the Mermaid panel renders a CodeMirror editor');
  await clickAt(pageSend, cm.x, cm.y);
  await sleep(250);
  await writeClip(pageSend, JSON.stringify(dClip));
  const cmBefore = await readDiagram(pageSend, diagId);
  await press(pageSend, 'v');
  await press(pageSend, 'd');
  d = await readDiagram(pageSend, diagId);
  assert(d.nodes.length === cmBefore.nodes.length, 'Diagram: ⌘V / ⌘D inside the CodeMirror editor are not intercepted', { before: cmBefore.nodes.length, after: d.nodes.length });
  await evalExpr(pageSend, `${STORE}.getState().setDiagramMermaidPanelOpen(${JSON.stringify(diagId)}, false)`);
  await sleep(300);

  // Page -> Diagram: Page-only cards are skipped with a visible notice
  await evalExpr(
    pageSend,
    `(() => { const s = ${STORE}.getState();
      const sh = s.addNode({ type: 'shape', position: { x: 1200, y: 100 }, width: 120, height: 50, data: { label: 'FromPage' } });
      const card = ${STORE}.getState().addNode({ type: 'pageCard', position: { x: 1200, y: 200 }, width: 160, height: 80, data: { label: 'Card', targetPageId: ${STORE}.getState().activePageId } });
      ${STORE}.getState().setSelectedNodes([sh, card]); })()`
  );
  await sleep(300);
  await press(pageSend, 'c'); // the Page owns the keyboard (no inner Diagram selection)
  const mixed = await readPayload(pageSend);
  assert(mixed?.nodes?.length === 2, 'Page: ⌘C copies a Shape and a Page card', mixed && mixed.nodes.map((n) => n.type));
  // Hover first: nothing selected inside the embedded Diagram, the Page selection is elsewhere, but the mouse is over the Diagram
  const dHoverBefore = await readDiagram(pageSend, diagId);
  const pageHoverBefore = await pageState(pageSend);
  const dph = await worldToClient(pageSend, 640, 480);
  await moveTo(pageSend, dph.x, dph.y);
  await sleep(100);
  await press(pageSend, 'v');
  d = await readDiagram(pageSend, diagId);
  const pageHoverAfter = await pageState(pageSend);
  assert(d.nodes.length === dHoverBefore.nodes.length + 1, 'Diagram (hover): ⌘V with the mouse over an embedded Diagram pastes INTO it', { before: dHoverBefore.nodes.length, after: d.nodes.length });
  assert(pageHoverAfter.nodes.length === pageHoverBefore.nodes.length, 'Diagram (hover): the Page itself received nothing', { before: pageHoverBefore.nodes.length, after: pageHoverAfter.nodes.length });
  await press(pageSend, 'z');
  d = await readDiagram(pageSend, diagId);
  assert(d.nodes.length === dHoverBefore.nodes.length, 'Diagram (hover): ONE ⌘Z removes the hover paste', d.nodes.length);
  const faRect3 = await rect(pageSend, "[data-testid='diagram-inner-node-fa']");
  await clickAt(pageSend, faRect3.x, faRect3.y);
  await sleep(250);
  const dBefore2 = await readDiagram(pageSend, diagId);
  const dp2 = await worldToClient(pageSend, 640, 480);
  await moveTo(pageSend, dp2.x, dp2.y);
  await press(pageSend, 'v');
  d = await readDiagram(pageSend, diagId);
  const added = d.nodes.filter((n) => !dBefore2.nodes.some((o) => o.id === n.id));
  assert(added.length === 1 && added[0].type === 'shape' && added[0].data.label === 'FromPage', 'Page -> Diagram: the Shape is pasted and the Page card is skipped', added.map((n) => n.type));
  const toast = await evalExpr(pageSend, `document.querySelector("[data-testid='tool-feedback-toast']")?.textContent ?? null`);
  assert(toast && /pageCard/.test(toast), 'Page -> Diagram: a visible notice names the skipped type', toast);
  await shot(pageSend, screenshotsDir, '54_page_to_diagram_skipped_notice.png');

  // Diagram -> Page
  await sleep(1700);
  const dNewRect = await rect(pageSend, `[data-testid='diagram-inner-node-${added[0].id}']`);
  await clickAt(pageSend, dNewRect.x, dNewRect.y);
  await sleep(250);
  await press(pageSend, 'c');
  await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection(null); ${STORE}.getState().setSelectedNodes([])`);
  await sleep(200);
  const pBefore = await pageState(pageSend);
  const pDiagToPage = await emptyPoint(pageSend);
  await moveTo(pageSend, pDiagToPage.x, pDiagToPage.y);
  await press(pageSend, 'v');
  st = await pageState(pageSend);
  assert(st.nodes.length === pBefore.nodes.length + 1 && st.nodes.find((n) => n.id === st.selected[0])?.label === 'FromPage', 'Diagram -> Page: the inner object is pasted onto the Page', st.nodes.length);
  // Diagram Focus: same keys, same scope
  await evalExpr(pageSend, `${STORE}.getState().setFocusedDiagramId(${JSON.stringify(diagId)})`);
  await sleep(900);
  const FOCUS = "[data-testid='focus-diagram-modal']";
  const fFa = await rect(pageSend, `${FOCUS} [data-testid='diagram-inner-node-fa']`);
  assert(fFa, 'Diagram Focus: the inner object renders in the Focus view');
  await clickAt(pageSend, fFa.x, fFa.y);
  await sleep(250);
  await press(pageSend, 'c');
  assert((await readPayload(pageSend))?.nodes?.[0]?.data?.label === 'A', 'Diagram Focus: ⌘C copies the inner object');
  const modal = await rect(pageSend, FOCUS);
  const fp = { x: Math.round(modal.left + modal.width * 0.7), y: Math.round(modal.top + modal.height * 0.75) };
  const fBefore = await readDiagram(pageSend, diagId);
  await moveTo(pageSend, fp.x, fp.y);
  await sleep(100);
  await press(pageSend, 'v');
  d = await readDiagram(pageSend, diagId);
  const fNew = d.nodes.find((n) => !fBefore.nodes.some((o) => o.id === n.id));
  assert(d.nodes.length === fBefore.nodes.length + 1 && fNew, 'Diagram Focus: ⌘V pastes one object', { before: fBefore.nodes.length, after: d.nodes.length });
  const fNewRect = await rect(pageSend, `${FOCUS} [data-testid='diagram-inner-node-${fNew.id}']`);
  assert(fNewRect && Math.abs(fNewRect.x - fp.x) <= 6 && Math.abs(fNewRect.y - fp.y) <= 6, 'Diagram Focus: the paste is centred on the mouse position', { pointer: fp, pasted: fNewRect && { x: fNewRect.x, y: fNewRect.y } });
  await press(pageSend, 'z');
  d = await readDiagram(pageSend, diagId);
  assert(d.nodes.length === fBefore.nodes.length, 'Diagram Focus: ONE ⌘Z removes the paste', d.nodes.length);
  await evalExpr(pageSend, `${STORE}.getState().setFocusedDiagramId(null)`);
  await sleep(500);
  console.log('  ✓ Diagram (Editing + Focus): ⌘C / ⌘V at the mouse, fresh Mermaid ID, Frame child, ⌘X, single-step Undo, menu Copy, CodeMirror not intercepted, Page <-> Diagram with a visible skip notice');

  // ===================================== Legacy / nested Diagram Focus =====================================
  const nested = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed(); s.setThemeMode('light');
      const pid = s.addPage('Node clipboard nested Focus'); s.setActivePage(pid);
      await sleep(250);
      const mmId = ${STORE}.getState().addNode({ type: 'mindmap', position: { x: 120, y: 80 }, width: 700, height: 440, data: { label: 'MM', title: 'MM' } });
      ${STORE}.getState().setMindMapMode([mmId], 'editing');
      const dId = ${STORE}.getState().addMindMapInnerNode([mmId], { type: 'diagram', position: { x: 60, y: 200 } });
      await sleep(300);
      ${STORE}.getState().setFocusedNestedDiagramTarget({ mindmapPath: [mmId], nodeId: dId });
      await sleep(1200);
      return { mmId, dId };
    })()`
  );
  assert(nested?.dId, 'Failed to open the nested Diagram Focus', nested);
  const NESTED = "[data-testid='focus-diagram-modal']";
  const countNested = () => evalExpr(pageSend, `document.querySelectorAll(${JSON.stringify(NESTED + ' .react-flow__node')}).length`);
  const n0 = await countNested();
  assert(n0 >= 2, 'Nested Diagram Focus renders its compiled objects', n0);
  const firstNode = await rect(pageSend, `${NESTED} .react-flow__node`);
  await clickAt(pageSend, firstNode.x, firstNode.y);
  await sleep(300);
  await press(pageSend, 'c');
  assert((await readPayload(pageSend))?.nodes?.length === 1, 'Nested Diagram Focus: ⌘C copies the selected object');
  const nestedView = await rect(pageSend, `${NESTED} .react-flow__pane`);
  const np = { x: Math.round(nestedView.left + nestedView.width * 0.7), y: Math.round(nestedView.top + nestedView.height * 0.8) };
  await moveTo(pageSend, np.x, np.y);
  await sleep(100);
  await press(pageSend, 'v');
  assert((await countNested()) === n0 + 1, 'Nested Diagram Focus: ⌘V pastes one object', { before: n0, after: await countNested() });
  const selectedNested = await rect(pageSend, `${NESTED} .react-flow__node.selected`);
  assert(selectedNested && Math.abs(selectedNested.x - np.x) <= 14 && Math.abs(selectedNested.y - np.y) <= 14, 'Nested Diagram Focus: the paste is centred on the mouse position (within the modal snap grid)', { pointer: np, pasted: selectedNested && { x: selectedNested.x, y: selectedNested.y } });
  await press(pageSend, 'd');
  assert((await countNested()) === n0 + 2, 'Nested Diagram Focus: ⌘D duplicates the selected object', await countNested());
  await press(pageSend, 'x');
  assert((await countNested()) === n0 + 1, 'Nested Diagram Focus: ⌘X removes the selected object after copying it', await countNested());
  assert((await readPayload(pageSend))?.nodes?.length === 1, 'Nested Diagram Focus: ⌘X put the object on the system clipboard');
  await shot(pageSend, screenshotsDir, '54_nested_diagram_focus.png');
  await dispatchKey(pageSend, { key: 'Escape', code: 'Escape', keyCode: 27 });
  await sleep(600);
  console.log('  ✓ Nested / legacy Diagram Focus: ⌘C / ⌘V at the mouse / ⌘D / ⌘X on the modal\'s own objects');

  // ===================================== MindMap =====================================
  const mm = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed(); s.setThemeMode('light');
      const pid = s.addPage('Node clipboard MindMap'); s.setActivePage(pid);
      await sleep(250);
      const st0 = ${STORE}.getState();
      const mmId = st0.addNode({ type: 'mindmap', position: { x: 120, y: 80 }, width: 760, height: 480, data: { label: 'MM', title: 'MM' } });
      ${STORE}.getState().setMindMapMode([mmId], 'editing');
      const rootId = ${STORE}.getState().nodes[mmId].data.mindmap.mainRootId;
      const c1 = ${STORE}.getState().addMindMapChild([mmId], rootId, 'Child 1');
      const g1 = ${STORE}.getState().addMindMapChild([mmId], c1, 'Grand 1');
      const c2 = ${STORE}.getState().addMindMapChild([mmId], rootId, 'Child 2');
      ${STORE}.getState().setSelectedNodes([]);
      await sleep(500);
      return { mmId, rootId, c1, g1, c2 };
    })()`
  );
  assert(mm?.mmId && mm.c2, 'Failed to seed the MindMap fixture', mm);
  const mmDoc = () =>
    evalExpr(
      pageSend,
      `(() => { const d = ${STORE}.getState().nodes[${JSON.stringify(mm.mmId)}].data.mindmap;
        return { nodes: d.nodes.map((n) => ({ id: n.id, type: n.type, src: n.data.src ?? null, x: n.position.x, y: n.position.y, label: n.data.label, floating: Boolean(n.data.isFloating), root: Boolean(n.data.isMindMapRoot), main: Boolean(n.data.isMainRoot) })),
          edges: d.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, kind: e.data?.edgeKind ?? 'branch' })) }; })()`
    );
  const mmBase = await mmDoc();

  const c1Rect = await rect(pageSend, `[data-testid='mindmap-inner-node-${mm.c1}']`);
  await clickAt(pageSend, c1Rect.x, c1Rect.y);
  await sleep(250);
  await press(pageSend, 'c');
  const mmClip = await readPayload(pageSend);
  assert(mmClip?.origin === 'mindmap' && mmClip.nodes.length === 2, 'MindMap: ⌘C copies the node together with all of its descendants', mmClip && { origin: mmClip.origin, n: mmClip.nodes.length });

  const c2Rect = await rect(pageSend, `[data-testid='mindmap-inner-node-${mm.c2}']`);
  await clickAt(pageSend, c2Rect.x, c2Rect.y);
  await sleep(250);
  await press(pageSend, 'v');
  let md = await mmDoc();
  assert(md.nodes.length === mmBase.nodes.length + 2, 'MindMap: ⌘V with a selected node pastes the subtree', { before: mmBase.nodes.length, after: md.nodes.length });
  const newRootId = await evalExpr(pageSend, `${STORE}.getState().activeMindMapSelection?.nodeIds?.[0]`);
  assert(md.edges.some((e) => e.source === mm.c2 && e.target === newRootId && e.kind === 'branch'), 'MindMap: the pasted node becomes a child of the selected node', md.edges.filter((e) => e.target === newRootId));
  assert(md.edges.some((e) => e.source === newRootId), 'MindMap: the pasted subtree keeps its internal Branch', md.edges.length);
  await shot(pageSend, screenshotsDir, '54_mindmap_paste_as_child.png');
  await press(pageSend, 'z');
  md = await mmDoc();
  assert(md.nodes.length === mmBase.nodes.length && md.edges.length === mmBase.edges.length, 'MindMap: ONE ⌘Z removes the pasted subtree', { n: md.nodes.length, e: md.edges.length });

  // right-click an empty spot of the MindMap: Paste => Floating node
  await dispatchKey(pageSend, { key: 'Escape', code: 'Escape', keyCode: 27 });
  await sleep(200);
  const mmView = await rect(pageSend, `[data-testid='mindmap-container-${mm.mmId}'], [data-mindmap-viewport="true"]`);
  const blank = { x: Math.round(mmView.left + mmView.width * 0.55), y: Math.round(mmView.top + mmView.height * 0.86) };
  await clickAt(pageSend, blank.x, blank.y, 'right');
  await sleep(400);
  const vpPaste = await rect(pageSend, "[data-testid='mindmap-vp-ctx-paste']");
  assert(vpPaste, 'MindMap: the viewport context menu offers Paste');
  await clickAt(pageSend, vpPaste.x, vpPaste.y);
  await settle(pageSend);
  md = await mmDoc();
  assert(md.nodes.length === mmBase.nodes.length + 2, 'MindMap: menu Paste adds the subtree', md.nodes.length);
  const floatRoot = md.nodes.find((n) => n.floating);
  assert(floatRoot && floatRoot.label === 'Child 1' && !floatRoot.main, 'MindMap: with no selected node the paste is a Floating node (never a second Main)', md.nodes.filter((n) => n.floating || n.main));
  await press(pageSend, 'z');

  // MindMap -> Page: nothing selected inside the MindMap => the Page owns the keyboard; Branch becomes a directed Connector
  await evalExpr(pageSend, `${STORE}.getState().setActiveMindMapSelection(null); ${STORE}.getState().setSelectedNodes([])`);
  await sleep(200);
  const mp = await pageState(pageSend);
  const ep = await emptyPoint(pageSend);
  await moveTo(pageSend, ep.x, ep.y);
  await press(pageSend, 'v');
  const mp2 = await pageState(pageSend);
  assert(mp2.nodes.length === mp.nodes.length + 2 && mp2.edges.length === mp.edges.length + 1, 'MindMap -> Page: the subtree is pasted as generic objects with one Connector', { nodes: mp2.nodes.length - mp.nodes.length, edges: mp2.edges.length - mp.edges.length });
  const newEdge = mp2.edges.find((e) => !mp.edges.some((o) => o.id === e.id));
  assert(newEdge.arrowEnd === true && newEdge.edgeKind === null, 'MindMap -> Page: the parent -> child Branch becomes a directed Connector', newEdge);
  assert(newEdge.sourceHandle === 'right' && newEdge.targetHandle === 'left', 'MindMap -> Page: a Left-to-Right Branch leaves its parent on the right and enters the child on the left', { sourceHandle: newEdge.sourceHandle, targetHandle: newEdge.targetHandle });
  const pastedPair = mp2.nodes.filter((n) => !mp.nodes.some((o) => o.id === n.id));
  const pRoot = pastedPair.find((n) => n.id === newEdge.source);
  const pKid = pastedPair.find((n) => n.id === newEdge.target);
  const mmFinal = await evalExpr(pageSend, `${STORE}.getState().nodes[${JSON.stringify(mm.mmId)}].data.mindmap.nodes.map((n) => ({ id: n.id, x: n.position.x, y: n.position.y }))`);
  const mmC1 = mmFinal.find((n) => n.id === mm.c1);
  const mmG1 = mmFinal.find((n) => n.id === mm.g1);
  assert(Math.abs((pKid.x - pRoot.x) - (mmG1.x - mmC1.x)) < 0.5 && Math.abs((pKid.y - pRoot.y) - (mmG1.y - mmC1.y)) < 0.5, 'MindMap -> Page: the pasted nodes keep the MindMap layout offsets', { page: { dx: pKid.x - pRoot.x, dy: pKid.y - pRoot.y }, mindmap: { dx: mmG1.x - mmC1.x, dy: mmG1.y - mmC1.y } });
  await shot(pageSend, screenshotsDir, '54_mindmap_to_page.png');
  await press(pageSend, 'z');

  // ---- hover first: Page Shape / Page Image -> the MindMap under the mouse (nothing selected inside it) ----
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const extras = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      const shape = s.addNode({ type: 'shape', position: { x: 960, y: 100 }, width: 140, height: 60, data: { label: 'PageShape' } });
      const img = ${STORE}.getState().addNode({ type: 'image', position: { x: 960, y: 200 }, width: 200, height: 150, data: { label: 'pixel.png', src: ${JSON.stringify(PNG)}, objectFit: 'contain' } });
      ${STORE}.getState().setActiveMindMapSelection(null); ${STORE}.getState().setSelectedNodes([]);
      await sleep(500);
      return { shape, img };
    })()`
  );
  await sleep(300);
  const shapeRect = await pageNodeRect(pageSend, extras.shape);
  assert(shapeRect, 'Page Shape fixture renders next to the MindMap');
  await clickAt(pageSend, shapeRect.x, shapeRect.y);
  await sleep(250);
  await press(pageSend, 'c');
  const pageBeforeHover = await pageState(pageSend);
  const mmBeforeHover = await mmDoc();
  const mmArea = await rect(pageSend, `[data-testid='mindmap-container-${mm.mmId}'], [data-mindmap-viewport="true"]`);
  const hoverPoint = { x: Math.round(mmArea.left + mmArea.width * 0.55), y: Math.round(mmArea.top + mmArea.height * 0.86) };
  await moveTo(pageSend, hoverPoint.x, hoverPoint.y);
  await sleep(100);
  await press(pageSend, 'v');
  md = await mmDoc();
  const hoverPasted = md.nodes.find((n) => !mmBeforeHover.nodes.some((o) => o.id === n.id));
  assert(md.nodes.length === mmBeforeHover.nodes.length + 1 && hoverPasted?.label === 'PageShape' && hoverPasted.floating, 'MindMap (hover): ⌘V with the mouse over an embedded MindMap (nothing selected inside) pastes a Floating node INTO it', md.nodes.length - mmBeforeHover.nodes.length);
  assert((await pageState(pageSend)).nodes.length === pageBeforeHover.nodes.length, 'MindMap (hover): the Page itself received nothing', (await pageState(pageSend)).nodes.length);
  await press(pageSend, 'z');

  // Page Image -> MindMap
  const imgRect = await pageNodeRect(pageSend, extras.img);
  await clickAt(pageSend, imgRect.x, imgRect.y);
  await sleep(250);
  await press(pageSend, 'c');
  await moveTo(pageSend, hoverPoint.x, hoverPoint.y);
  await sleep(100);
  await press(pageSend, 'v');
  await sleep(300);
  md = await mmDoc();
  const mmImage = md.nodes.find((n) => n.type === 'image');
  assert(mmImage && mmImage.src === PNG, 'Page Image -> MindMap: the Image is pasted into the MindMap with its source', mmImage);
  const mmImageDom = await evalExpr(pageSend, `document.querySelector("[data-testid='mindmap-inner-node-${mmImage?.id}'] img")?.getAttribute('src') ?? null`);
  assert(mmImageDom === PNG, 'Page Image -> MindMap: the pasted Image renders its <img> inside the MindMap', mmImageDom && mmImageDom.slice(0, 30));
  await shot(pageSend, screenshotsDir, '54_page_image_to_mindmap.png');

  // MindMap Image -> Page
  const mmImageRect = await rect(pageSend, `[data-testid='mindmap-inner-node-${mmImage.id}']`);
  await clickAt(pageSend, mmImageRect.x, mmImageRect.y);
  await sleep(250);
  await press(pageSend, 'c');
  const freshImgRect = await pageNodeRect(pageSend, extras.img);
  const pagePoint = { x: freshImgRect.x, y: freshImgRect.bottom + 90 };
  const pageBeforeImg = await pageState(pageSend);
  await evalExpr(pageSend, `${STORE}.getState().setActiveMindMapSelection(null); ${STORE}.getState().setSelectedNodes([])`);
  await moveTo(pageSend, pagePoint.x, pagePoint.y);
  await sleep(100);
  await press(pageSend, 'v');
  st = await pageState(pageSend);
  const pastedImg = st.nodes.find((n) => !pageBeforeImg.nodes.some((o) => o.id === n.id));
  assert(st.nodes.length === pageBeforeImg.nodes.length + 1 && pastedImg?.type === 'image' && pastedImg.src === PNG, 'MindMap Image -> Page: the Image is pasted onto the Page with its source', pastedImg);
  console.log('  ✓ MindMap: ⌘C includes descendants, ⌘V as child of the selected node / Floating via menu, single-step Undo, MindMap -> Page conversion');
  await pageSend('Emulation.setFocusEmulationEnabled', { enabled: false });
}
