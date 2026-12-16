/**
 * E2E Step 96 (#291, spec #252): AI images in Images inside a Diagram and a MindMap. A fake image service
 * (page test hook `setImageService`) answers the first generate with a 192x108 PNG and later ones with a
 * 108x192 PNG. Real clicks: the empty inner Image's "Generate with AI" button opens the generate dialog and the
 * picture lands in that Image (one Undo step, no new object); "Regenerate" in the Diagram's bar leaves a
 * pending new image drawn offset over the Image inside the Diagram; Compare, then choose it. Edit with AI is in
 * the bar. A MindMap's inner Image does the same through its own button, bar and menu. A locked inner Image
 * disables the buttons. Generating again into an Image that already has a picture leaves a pending new image
 * (the picture is not overwritten). Console errors fail the run.
 */
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { clickAt, evalExpr, sleep, waitForExpr } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const PROMPT = 'a lighthouse at dusk';

/** A real, decodable `width`x`height` RGB PNG filled with `rgb`, as base64. */
function solidPngBase64(width, height, rgb) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((1 + width * 3) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set(rgb, y * (1 + width * 3) + 1 + x * 3);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}


const fakeImageService = (first, later) => `{
  calls: 0,
  async generate() { this.calls++; return { mimeType: 'image/png', base64: this.calls === 1 ? ${JSON.stringify(first)} : ${JSON.stringify(later)} }; },
  async edit() { return { mimeType: 'image/png', base64: ${JSON.stringify(later)} }; },
}`;

async function clickTestId(pageSend, testId) {
  const box = await evalExpr(pageSend, `(() => { const r = ${el(testId)}?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
  assert(box, `"${testId}" is on screen`);
  await clickAt(pageSend, box.x, box.y);
}

async function generateInto(pageSend, buttonId) {
  await clickTestId(pageSend, buttonId);
  await waitForExpr(pageSend, `Boolean(${el('generate-image-dialog')})`, 'the generate dialog to open');
  await evalExpr(pageSend, `(${el('generate-image-prompt')}.focus(), ${el('generate-image-prompt')}.select(), true)`);
  await pageSend('Input.insertText', { text: PROMPT });
  await clickTestId(pageSend, 'generate-image-submit');
  await waitForExpr(pageSend, `Boolean(${el('generate-image-done')})`, 'the image to be put in');
  await clickTestId(pageSend, 'generate-image-close');
  await waitForExpr(pageSend, `!${el('generate-image-dialog')}`, 'the dialog to close');
}

export async function runStep96AiInnerImages(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 96] Verifying AI images inside a Diagram and a MindMap (#291)...');
  const shot = async (name) => {
    if (!screenshotsDir) return;
    const result = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, name), Buffer.from(result.result.data, 'base64'));
  };
  const original = solidPngBase64(192, 108, [79, 70, 229]);
  const later = solidPngBase64(108, 192, [225, 29, 72]);

  const ids = await evalExpr(pageSend, `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI inner images E2E'));
    s.setSelectedNodes([]);
    await sleep(200);
    const m = /translate\\(([-\\d.]+)px,\\s*([-\\d.]+)px\\)\\s*scale\\(([-\\d.]+)\\)/.exec(document.querySelector('.react-flow__viewport')?.style.transform || '');
    const vtx = m ? parseFloat(m[1]) : 0, vty = m ? parseFloat(m[2]) : 0, vsc = m ? parseFloat(m[3]) : 1;
    const d = ${STORE}.getState().addNode({
      type: 'diagram',
      position: { x: Math.round((190 - vtx) / vsc), y: Math.round((90 - vty) / vsc) },
      width: 760, height: 520, locked: false,
      data: { label: 'Inner images', title: 'Inner images', locked: false },
    });
    const img = ${STORE}.getState().addDiagramInnerNode(d, { type: 'image', position: { x: 80, y: 90 }, width: 260, height: 160, data: { label: 'Picture' } });
    ${STORE}.getState().setDiagramViewport(d, { x: 0, y: 0, zoom: 1 });
    ${STORE}.getState().setDiagramMode(d, 'editing');
    ${STORE}.getState().setToolMode('select');
    await sleep(350);
    return { d, img };
  })()`);
  const { d, img } = ids;
  await evalExpr(pageSend, `(window.__e2eFakeImageService = ${fakeImageService(original, later)}, window.__CREATIVE_NEURO_AI__.setImageService(window.__e2eFakeImageService), true)`);
  const inner = () => evalExpr(pageSend, `(() => {
    const n = ${STORE}.getState().nodes['${d}'].data.diagram.nodes.find((x) => x.id === '${img}');
    return { width: n.width, height: n.height, data: n.data, count: ${STORE}.getState().nodes['${d}'].data.diagram.nodes.length, undo: ${STORE}.temporal.getState().pastStates.length };
  })()`);

  // Generate into the empty inner Image.
  await waitForExpr(pageSend, `Boolean(${el(`inner-image-generate-${img}`)})`, 'the Generate with AI button in the empty Image');
  const empty = await inner();
  await generateInto(pageSend, `inner-image-generate-${img}`);
  let state = await inner();
  assert(state.data.assetId && state.data.aiImage?.prompt === PROMPT, 'The picture and its settings are in the inner Image', state.data);
  assert(state.count === empty.count && state.undo === empty.undo + 1, 'No new object, one Undo step', { empty, state });
  assert(state.width === 260 && state.height === Math.round(260 * (108 / 192)), 'Width kept, height follows the picture', state);
  console.log('  \u2713 The generate dialog puts a picture into an empty Image inside a Diagram');

  // Regenerate from the Diagram's bar: a pending image drawn over the Image, inside the Diagram.
  await evalExpr(pageSend, `(${STORE}.getState().setActiveDiagramSelection({ diagramPath: ['${d}'], nodeIds: ['${img}'], edgeIds: [], editingItemId: null, editingInitialValue: null }), true)`);
  await waitForExpr(pageSend, `Boolean(${el('action-image-regenerate')}) && Boolean(${el('action-image-edit')})`, 'Regenerate and Edit in the Diagram bar');
  const picture = state.data.assetId;
  await clickTestId(pageSend, 'action-image-regenerate');
  await waitForExpr(pageSend, `Boolean(${el(`pending-image-done-${img}`)}) && Boolean(${el(`pending-image-compare-${img}`)})`, 'the pending image and Compare inside the Diagram');
  state = await inner();
  assert(state.data.assetId === picture && state.data.pendingImage?.naturalWidth === 108, 'The original stays; the new image is pending', state.data);
  assert(state.undo === empty.undo + 2, 'Regenerating is one more Undo step', state);
  await shot('96_ai_inner_pending.png');

  await clickTestId(pageSend, `pending-image-compare-${img}`);
  await waitForExpr(pageSend, `Boolean(${el('compare-images-choose')})`, 'the compare dialog');
  await clickTestId(pageSend, 'compare-images-choose');
  await waitForExpr(pageSend, `!${el('compare-images-dialog')}`, 'the compare dialog to close');
  state = await inner();
  assert(state.data.assetId !== picture && !state.data.pendingImage, 'The new image was chosen', state.data);
  assert(state.height === Math.round(260 * (192 / 108)), 'Height follows the chosen picture', state);
  console.log('  \u2713 Regenerate inside a Diagram: pending image, Compare, choose');

  // Locked: the bar buttons are disabled.
  await evalExpr(pageSend, `(${STORE}.getState().updateDiagramInnerNode(['${d}'], '${img}', { locked: true, data: { locked: true } }), true)`);
  await waitForExpr(pageSend, `${el('action-image-regenerate')}?.disabled === true && ${el('action-image-edit')}?.disabled === true`, 'the bar buttons to be disabled while locked');
  await evalExpr(pageSend, `(${STORE}.getState().updateDiagramInnerNode(['${d}'], '${img}', { locked: false, data: { locked: false } }), ${STORE}.getState().setActiveDiagramSelection(null), true)`);
  console.log('  \u2713 A locked inner Image cannot be regenerated or edited');

  // MindMap: the same through its own button, bar and menu.
  const mmIds = await evalExpr(pageSend, `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI inner images MindMap E2E'));
    await sleep(250);
    const mm = ${STORE}.getState().addNode({ type: 'mindmap', position: { x: 60, y: 60 }, width: 1000, height: 640, data: { label: 'MM', title: 'MM' } });
    ${STORE}.getState().setMindMapMode([mm], 'editing');
    const mmImg = ${STORE}.getState().addMindMapInnerNode([mm], { type: 'image', position: { x: 420, y: 80 }, width: 240, height: 160, label: 'Picture', data: {} });
    ${STORE}.getState().setSelectedNodes([]);
    await sleep(450);
    return { mm, mmImg };
  })()`);
  const { mm, mmImg } = mmIds;
  const mmInner = () => evalExpr(pageSend, `(() => {
    const doc = ${STORE}.getState().nodes['${mm}'].data.mindmap;
    const n = doc.nodes.find((x) => x.id === '${mmImg}');
    return { width: n.width, height: n.height, data: n.data, count: doc.nodes.length, undo: ${STORE}.temporal.getState().pastStates.length };
  })()`);
  await evalExpr(pageSend, `(window.__e2eFakeImageService.calls = 0, true)`);
  await waitForExpr(pageSend, `Boolean(${el(`inner-image-generate-${mmImg}`)})`, 'the Generate with AI button in the empty MindMap Image');
  const mmEmpty = await mmInner();
  await generateInto(pageSend, `inner-image-generate-${mmImg}`);
  let mmState = await mmInner();
  assert(mmState.data.assetId && mmState.data.aiImage?.prompt === PROMPT, 'The picture is in the MindMap Image', mmState.data);
  assert(mmState.count === mmEmpty.count && mmState.undo === mmEmpty.undo + 1, 'No new node, one Undo step', { mmEmpty, mmState });
  await evalExpr(pageSend, `(${STORE}.getState().setActiveMindMapSelection({ mindmapPath: ['${mm}'], nodeIds: ['${mmImg}'], edgeIds: [], summaryIds: [], boundaryIds: [], editingItemId: null }), true)`);
  await waitForExpr(pageSend, `Boolean(${el('mindmap-inner-image-regenerate')}) && Boolean(${el('mindmap-inner-image-edit')})`, 'Regenerate and Edit in the MindMap bar');
  const mmPicture = mmState.data.assetId;
  await clickTestId(pageSend, 'mindmap-inner-image-regenerate');
  await waitForExpr(pageSend, `Boolean(${el(`pending-image-compare-${mmImg}`)})`, 'the pending image and Compare inside the MindMap');
  await shot('96_ai_inner_mindmap_pending.png');
  await clickTestId(pageSend, `pending-image-compare-${mmImg}`);
  await waitForExpr(pageSend, `Boolean(${el('compare-images-choose')})`, 'the compare dialog');
  await clickTestId(pageSend, 'compare-images-choose');
  await waitForExpr(pageSend, `!${el('compare-images-dialog')}`, 'the compare dialog to close');
  mmState = await mmInner();
  assert(mmState.data.assetId !== mmPicture && !mmState.data.pendingImage, 'The new image replaced the MindMap Image picture', mmState.data);
  console.log('  \u2713 A MindMap Image takes a generated picture and regenerates with a pending image');

  // The right-click menu offers the AI entries too.
  const box = await evalExpr(pageSend, `(() => { const r = ${el(`mindmap-inner-node-${mmImg}`)}?.getBoundingClientRect(); return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  assert(box, 'The MindMap Image is on screen');
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'right', clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'right', clickCount: 1 });
  await waitForExpr(pageSend, `Boolean(${el('mindmap-ctx-regenerate-image')}) && Boolean(${el('mindmap-ctx-edit-image')}) && Boolean(${el('mindmap-ctx-generate-image')})`, 'the MindMap Image menu entries');
  console.log('  \u2713 The MindMap Image menu offers generate, regenerate and edit');

  // Generating into an Image that already has a picture never overwrites it: the result is a pending new image.
  const beforeAgain = await mmInner();
  await evalExpr(pageSend, `(${el('mindmap-ctx-generate-image')}.click(), true)`);
  await waitForExpr(pageSend, `Boolean(${el('generate-image-dialog')})`, 'the generate dialog to open on a pictured Image');
  await evalExpr(pageSend, `(${el('generate-image-prompt')}.focus(), ${el('generate-image-prompt')}.select(), true)`);
  await pageSend('Input.insertText', { text: PROMPT });
  await clickTestId(pageSend, 'generate-image-submit');
  await waitForExpr(pageSend, `!${el('generate-image-dialog')} && Boolean(${el(`pending-image-compare-${mmImg}`)})`, 'the new image to be pending, not put in');
  mmState = await mmInner();
  assert(mmState.data.assetId === beforeAgain.data.assetId && mmState.data.pendingImage?.assetId, 'The picture stays; the generated image is pending', mmState.data);
  assert(mmState.undo === beforeAgain.undo + 1, 'One more Undo step', { beforeAgain, mmState });
  console.log('  \u2713 Generating into an Image that has a picture leaves a pending new image');

  await evalExpr(pageSend, `(${STORE}.getState().setActiveMindMapSelection(null), window.__CREATIVE_NEURO_AI__.setImageService(null), delete window.__e2eFakeImageService, true)`);
}
