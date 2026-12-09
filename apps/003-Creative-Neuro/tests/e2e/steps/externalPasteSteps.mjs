/**
 * Real-Chrome CDP E2E (#100): pasting text / images that come from OUTSIDE the App. Real CDP keyboard (Meta+V / Z)
 * and mouse input only (rules.md 9.1: no JS .click() / dispatchEvent). The clipboard content is placed through
 * `navigator.clipboard.write` of a ClipboardItem (permissions granted by the runner, as for Step 54).
 */
import fs from 'node:fs';
import path from 'node:path';
import { sleep, evalExpr, clickAt, pressModKey } from './cdpHelpers.mjs';
import { assert, seedDiagramWithFrame, readDiagram } from './diagramFrameParitySteps.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const KEY = { v: 86, z: 90 };

const press = async (pageSend, k) => {
  await pressModKey(pageSend, k, KEY[k]);
  await sleep(k === 'v' ? 700 : 300);
};
const moveTo = (pageSend, x, y) =>
  pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(x), y: Math.round(y), button: 'none', buttons: 0 });

/** Puts external content on the real system clipboard: optional text and / or a generated PNG of w x h. */
const setClipboard = (pageSend, { text, image }) =>
  evalExpr(
    pageSend,
    `(async () => {
      const parts = {};
      ${text ? `parts['text/plain'] = new Blob([${JSON.stringify(text)}], { type: 'text/plain' });` : ''}
      ${
        image
          ? `const c = document.createElement('canvas'); c.width = ${image.w}; c.height = ${image.h};
             const g = c.getContext('2d'); g.fillStyle = '#d33'; g.fillRect(0, 0, c.width, c.height);
             g.fillStyle = '#fff'; g.fillRect(10, 10, c.width / 2, c.height / 2);
             parts['image/png'] = await new Promise((r) => c.toBlob(r, 'image/png'));`
          : ''
      }
      await navigator.clipboard.write([new ClipboardItem(parts)]);
      return true;
    })()`
  );

const rect = (pageSend, selector) =>
  evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
  );

const pageState = (pageSend) =>
  evalExpr(
    pageSend,
    `(() => { const s = ${STORE}.getState(); const p = s.pages[s.activePageId];
      return { nodes: p.nodeIds.map((id) => s.nodes[id]).filter(Boolean).map((n) => ({ id: n.id, type: n.type, label: n.data.label ?? '', parentId: n.parentId ?? null, w: n.width ?? null, h: n.height ?? null, assetId: n.data.assetId ?? null, natW: n.data.naturalWidth ?? null })),
        selected: s.selectedNodeIds }; })()`
  );

async function shot(pageSend, screenshotsDir, name) {
  if (!screenshotsDir) return;
  const ss = await pageSend('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(screenshotsDir, name), Buffer.from(ss.result.data, 'base64'));
  console.log(`  (real Chrome viewport screenshot: ${name})`);
}

export async function runStep55ExternalPaste(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 55] Paste external text / image from the system clipboard (#100)...');
  await pageSend('Emulation.setFocusEmulationEnabled', { enabled: true });

  const ids = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed(); s.setThemeMode('light');
      const pid = s.addPage('External paste'); s.setActivePage(pid);
      await sleep(250);
      const a = ${STORE}.getState().addNode({ type: 'shape', position: { x: 300, y: 200 }, width: 140, height: 60, data: { label: 'Alpha' } });
      const fr = ${STORE}.getState().addNode({ type: 'frame', position: { x: 760, y: 330 }, width: 380, height: 240, data: { title: 'Box', label: 'Box' } });
      ${STORE}.getState().setSelectedNodes([]);
      await sleep(400);
      return { a, fr };
    })()`
  );
  assert(ids?.a && ids?.fr, 'Failed to seed fixtures', ids);
  const flow = await rect(pageSend, '.react-flow');
  const free = { x: Math.round(flow.left + flow.width * 0.3), y: Math.round(flow.top + flow.height * 0.85) };

  // --- external plain text -> Text node at the mouse ---
  const base = await pageState(pageSend);
  await setClipboard(pageSend, { text: 'Hello from another app\nsecond line' });
  await moveTo(pageSend, free.x, free.y);
  await sleep(100);
  await press(pageSend, 'v');
  let st = await pageState(pageSend);
  assert(st.nodes.length === base.nodes.length + 1, 'external text: ⌘V adds exactly one object', { before: base.nodes.length, after: st.nodes.length });
  const textNode = st.nodes.find((n) => n.id === st.selected[0]);
  assert(textNode?.type === 'text' && textNode.label === 'Hello from another app\nsecond line', 'external text: a Text node carrying the text (line breaks kept)', textNode);
  assert(textNode.w <= 320, 'external text: wraps inside 320px', textNode);
  const tr = await rect(pageSend, `.react-flow__node[data-id="${textNode.id}"]`);
  assert(Math.abs(tr.x - free.x) < 8 && Math.abs(tr.y - free.y) < 8, 'external text: centred on the mouse', { node: [tr.x, tr.y], mouse: free });
  await shot(pageSend, screenshotsDir, '55_external_text_paste.png');
  await press(pageSend, 'z');
  assert((await pageState(pageSend)).nodes.length === base.nodes.length, 'external text: ONE ⌘Z removes it');

  // --- external image (with a text/plain beside it) -> Image node, <= 400px, renders ---
  await setClipboard(pageSend, { text: 'https://example.com/pic.png', image: { w: 1200, h: 600 } });
  await moveTo(pageSend, free.x, free.y);
  await sleep(100);
  await press(pageSend, 'v');
  await sleep(500);
  st = await pageState(pageSend);
  assert(st.nodes.length === base.nodes.length + 1, 'external image: ⌘V adds exactly one object', { after: st.nodes.length });
  const img = st.nodes.find((n) => n.id === st.selected[0]);
  assert(img?.type === 'image' && img.assetId, 'external image: the image wins over the text beside it and is stored as an asset', img);
  assert(img.w === 400 && img.h === 200, 'external image: scaled proportionally to 400px wide', img);
  assert(img.natW === 1200, 'external image: the original size is kept in the data', img);
  const rendered = await evalExpr(
    pageSend,
    `(() => { const im = document.querySelector('.react-flow__node[data-id="${img.id}"] img'); const r = im?.getBoundingClientRect();
      return im ? { complete: im.complete, natW: im.naturalWidth, w: r.width } : null; })()`
  );
  assert(rendered && rendered.complete && rendered.natW > 0 && rendered.w <= 400.5, 'external image: renders in real Chrome, <= 400px wide', rendered);
  await shot(pageSend, screenshotsDir, '55_external_image_paste.png');
  await press(pageSend, 'z');
  assert((await pageState(pageSend)).nodes.length === base.nodes.length, 'external image: ONE ⌘Z removes it');

  // --- landing in a Frame makes it the Frame's child (a selected Shape would take the text: see Step 57) ---
  await clickAt(pageSend, free.x, free.y);
  await sleep(150);
  const fr = await rect(pageSend, `.react-flow__node[data-id="${ids.fr}"]`);
  await setClipboard(pageSend, { text: 'in the frame' });
  await moveTo(pageSend, fr.x, fr.y);
  await sleep(100);
  await press(pageSend, 'v');
  st = await pageState(pageSend);
  const inFrame = st.nodes.find((n) => n.label === 'in the frame');
  assert(inFrame?.parentId === ids.fr, 'Frame: external text pasted over an expanded Frame becomes its child', inFrame);

  // --- MindMap: image becomes an image node; text becomes a child of the selected node ---
  const mm = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed(); s.setThemeMode('light');
      const pid = s.addPage('External paste MindMap'); s.setActivePage(pid);
      await sleep(250);
      const mmId = ${STORE}.getState().addNode({ type: 'mindmap', position: { x: 120, y: 80 }, width: 760, height: 480, data: { label: 'MM', title: 'MM' } });
      ${STORE}.getState().setMindMapMode([mmId], 'editing');
      const rootId = ${STORE}.getState().nodes[mmId].data.mindmap.mainRootId;
      ${STORE}.getState().setSelectedNodes([]);
      await sleep(500);
      return { mmId, rootId };
    })()`
  );
  const mmDoc = () =>
    evalExpr(
      pageSend,
      `(() => { const d = ${STORE}.getState().nodes[${JSON.stringify(mm.mmId)}].data.mindmap;
        return { nodes: d.nodes.map((n) => ({ id: n.id, type: n.type, label: n.data.label, assetId: n.data.assetId ?? null, floating: Boolean(n.data.isFloating) })),
          edges: d.edges.map((e) => ({ source: e.source, target: e.target })),
          selected: ${STORE}.getState().activeMindMapSelection?.nodeIds ?? [] }; })()`
    );
  const view = await rect(pageSend, `[data-testid='mindmap-container-${mm.mmId}'], [data-mindmap-viewport="true"]`);
  const spot = { x: Math.round(view.left + view.width * 0.8), y: Math.round(view.top + view.height * 0.8) };
  const mmBase = await mmDoc();
  await setClipboard(pageSend, { image: { w: 900, h: 450 } });
  await moveTo(pageSend, spot.x, spot.y);
  await sleep(100);
  await press(pageSend, 'v');
  await sleep(400);
  let md = await mmDoc();
  const mmImg = md.nodes.find((n) => n.type === 'image');
  assert(md.nodes.length === mmBase.nodes.length + 1 && mmImg?.assetId, 'MindMap: external image becomes an image node with a stored asset', md.nodes);
  await press(pageSend, 'z');
  assert((await mmDoc()).nodes.length === mmBase.nodes.length, 'MindMap: ONE ⌘Z removes the image node');

  const rootRect = await rect(pageSend, `[data-testid='mindmap-inner-node-${mm.rootId}']`);
  await clickAt(pageSend, rootRect.x, rootRect.y);
  await sleep(250);
  await setClipboard(pageSend, { text: 'child from outside' });
  await moveTo(pageSend, spot.x, spot.y);
  await sleep(100);
  await press(pageSend, 'v');
  md = await mmDoc();
  const child = md.nodes.find((n) => n.label === 'child from outside');
  assert(child && md.edges.some((e) => e.source === mm.rootId && e.target === child.id), 'MindMap: external text becomes a child of the selected node', md.edges);
  await shot(pageSend, screenshotsDir, '55_external_paste_mindmap.png');
  // Don't leak emulated focus into later steps: with it, this tab would always look focused (#157).
  await pageSend('Emulation.setFocusEmulationEnabled', { enabled: false });
  console.log('  Step 55 passed.');
}

/**
 * Step 57 (#100 follow-up): external text pasted while ONE Shape / Text is selected REPLACES its text, on the Page and
 * inside an Editing Diagram. Node count unchanged, ONE Cmd+Z restores the old text. Real CDP clicks and Meta+V / Meta+Z only.
 */
export async function runStep57ExternalPasteReplace(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 57] External text replaces the selected Shape / Text on the Page and in a Diagram (#100)...');
  await pageSend('Emulation.setFocusEmulationEnabled', { enabled: true });

  // ---------- Page ----------
  const ids = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed(); s.setThemeMode('light');
      const pid = s.addPage('External paste replace'); s.setActivePage(pid);
      await sleep(250);
      const a = ${STORE}.getState().addNode({ type: 'shape', position: { x: 300, y: 200 }, width: 140, height: 60, data: { label: 'Alpha' } });
      const b = ${STORE}.getState().addNode({ type: 'shape', position: { x: 600, y: 200 }, width: 140, height: 60, data: { label: 'Beta' } });
      ${STORE}.getState().setSelectedNodes([]);
      await sleep(400);
      return { a, b };
    })()`
  );
  assert(ids?.a && ids?.b, 'Failed to seed fixtures', ids);
  const flow = await rect(pageSend, '.react-flow');
  const free = { x: Math.round(flow.left + flow.width * 0.3), y: Math.round(flow.top + flow.height * 0.85) };
  const labelOf = (st, id) => st.nodes.find((n) => n.id === id)?.label;

  const base = await pageState(pageSend);
  const alpha = await rect(pageSend, `.react-flow__node[data-id="${ids.a}"]`);
  await clickAt(pageSend, alpha.x, alpha.y);
  await sleep(200);
  await setClipboard(pageSend, { text: 'Replaced from outside' });
  await press(pageSend, 'v');
  let st = await pageState(pageSend);
  assert(st.nodes.length === base.nodes.length, 'Page: replacing adds no object', { before: base.nodes.length, after: st.nodes.length });
  assert(labelOf(st, ids.a) === 'Replaced from outside', 'Page: the selected Shape now carries the pasted text', labelOf(st, ids.a));
  assert(labelOf(st, ids.b) === 'Beta', 'Page: other objects are untouched', labelOf(st, ids.b));
  await shot(pageSend, screenshotsDir, '57_external_text_replaces_page.png');
  await press(pageSend, 'z');
  st = await pageState(pageSend);
  assert(labelOf(st, ids.a) === 'Alpha' && st.nodes.length === base.nodes.length, 'Page: ONE Cmd+Z restores the old text', labelOf(st, ids.a));

  // Nothing selected: still a new Text node
  await clickAt(pageSend, free.x, free.y);
  await sleep(200);
  await setClipboard(pageSend, { text: 'new text node' });
  await moveTo(pageSend, free.x, free.y);
  await sleep(100);
  await press(pageSend, 'v');
  st = await pageState(pageSend);
  assert(st.nodes.length === base.nodes.length + 1 && st.nodes.some((n) => n.type === 'text' && n.label === 'new text node'), 'Page: with nothing selected the text still becomes a new Text node', st.nodes.length);
  assert(labelOf(st, ids.a) === 'Alpha', 'Page: and the Shape stays untouched', labelOf(st, ids.a));

  // ---------- Diagram (Editing) ----------
  const { diagId } = await seedDiagramWithFrame(pageSend, 'External paste replace Diagram');
  await evalExpr(pageSend, `${STORE}.getState().setDiagramMode(${JSON.stringify(diagId)}, 'editing'); ${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}])`);
  await sleep(300);
  const fa = await rect(pageSend, "[data-testid='diagram-inner-node-fa']");
  await clickAt(pageSend, fa.x, fa.y);
  await sleep(250);
  assert(
    (await evalExpr(pageSend, `${STORE}.getState().activeDiagramSelection?.nodeIds?.join()`)) === 'fa',
    'Diagram: a real click selects the inner Shape'
  );
  const dBefore = await readDiagram(pageSend, diagId);
  await setClipboard(pageSend, { text: 'Diagram replaced' });
  await press(pageSend, 'v');
  let d = await readDiagram(pageSend, diagId);
  assert(d.nodes.length === dBefore.nodes.length, 'Diagram: replacing adds no inner object', { before: dBefore.nodes.length, after: d.nodes.length });
  assert(d.nodes.find((n) => n.id === 'fa')?.data.label === 'Diagram replaced', 'Diagram: the selected Shape now carries the pasted text', d.nodes.find((n) => n.id === 'fa')?.data);
  assert(d.nodes.find((n) => n.id === 'fb')?.data.label === dBefore.nodes.find((n) => n.id === 'fb')?.data.label, 'Diagram: other inner objects are untouched');
  await shot(pageSend, screenshotsDir, '57_external_text_replaces_diagram.png');
  await press(pageSend, 'z');
  d = await readDiagram(pageSend, diagId);
  assert(d.nodes.find((n) => n.id === 'fa')?.data.label === 'A' && d.nodes.length === dBefore.nodes.length, 'Diagram: ONE Cmd+Z restores the old text', d.nodes.find((n) => n.id === 'fa')?.data.label);
  await pageSend('Emulation.setFocusEmulationEnabled', { enabled: false });
  console.log('  Step 57 passed.');
}
