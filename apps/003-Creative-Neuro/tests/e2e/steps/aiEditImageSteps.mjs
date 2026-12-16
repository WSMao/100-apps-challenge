/**
 * E2E Step 94 (#289, spec #252): edit an Image with AI. A fake image service (page test hook `setImageService`)
 * answers generate with a 192x108 PNG and edit with a 108x192 one, and records what edit was asked. Real clicks:
 * select the Image, "Edit with AI" in the bar, type an instruction, submit; see the progress, the done mark and
 * the offset new image; compare and choose it (height follows the new shape). An imported Image (no description)
 * offers Edit but not Regenerate. Editing with a pending image asks first. A locked Image cannot be edited.
 * A failing service leaves the original alone and shows the error on the Image. Console errors fail the run.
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
const INSTRUCTION = 'make the sky pink';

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

/** generate answers `first`; edit answers `edited` (or fails when `window.__e2eEditFails`); edit waits for `window.__e2eImageRelease()`. */
const fakeImageService = (first, edited) => `{
  edits: [],
  async generate() { return { mimeType: 'image/png', base64: ${JSON.stringify(first)} }; },
  edit(request, { signal } = {}) {
    this.edits.push(request);
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(new DOMException('cancelled', 'AbortError'));
      if (signal?.aborted) return onAbort();
      signal?.addEventListener('abort', onAbort, { once: true });
      window.__e2eImageRelease = () => (window.__e2eEditFails ? reject(new Error('boom')) : resolve({ mimeType: 'image/png', base64: ${JSON.stringify(edited)} }));
    });
  },
}`;

const imageState = (id) => `(() => {
  const s = ${STORE}.getState();
  const n = s.nodes['${id}'];
  return n && { width: n.width, height: n.height, position: n.position, data: n.data, pageObjects: s.pages[s.activePageId].nodeIds.length, undo: ${STORE}.temporal.getState().pastStates.length };
})()`;

async function clickTestId(pageSend, testId) {
  const box = await evalExpr(pageSend, `(() => { const r = ${el(testId)}?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
  assert(box, `"${testId}" is on screen`);
  await clickAt(pageSend, box.x, box.y);
}

export async function runStep94AiEditImage(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 94] Verifying edit with AI: instruction, pending new image, compare, choose (#289)...');
  const shot = async (name) => {
    if (!screenshotsDir) return;
    const result = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, name), Buffer.from(result.result.data, 'base64'));
  };

  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI edit E2E'));
    s.setSelectedNodes([]);
    return true;
  })()`);
  await sleep(200);
  const original = solidPngBase64(192, 108, [79, 70, 229]);
  const edited = solidPngBase64(108, 192, [225, 29, 72]);
  await evalExpr(pageSend, `(window.__e2eFakeImageService = ${fakeImageService(original, edited)}, window.__CREATIVE_NEURO_AI__.setImageService(window.__e2eFakeImageService), true)`);

  // An AI-generated Image to edit (the dialog of Step 89).
  await clickTestId(pageSend, 'toolbar-generate-image');
  await waitForExpr(pageSend, `Boolean(${el('generate-image-dialog')})`, 'the generate dialog to open');
  await evalExpr(pageSend, `(${el('generate-image-prompt')}.focus(), true)`);
  await pageSend('Input.insertText', { text: PROMPT });
  await clickTestId(pageSend, 'generate-image-submit');
  await waitForExpr(pageSend, `Boolean(${el('generate-image-done')})`, 'the image to be added');
  await clickTestId(pageSend, 'generate-image-close');
  await waitForExpr(pageSend, `!${el('generate-image-dialog')}`, 'the dialog to close');
  const id = await evalExpr(pageSend, `${STORE}.getState().selectedNodeIds[0]`);
  assert(id, 'The generated Image is selected');
  const first = await evalExpr(pageSend, imageState(id));
  await waitForExpr(pageSend, `Boolean(${el('action-image-edit')})`, 'Edit with AI in the Image bar');

  // Edit: the dialog needs an instruction; the original and instruction go to the service.
  await clickTestId(pageSend, 'action-image-edit');
  await waitForExpr(pageSend, `Boolean(${el('edit-image-dialog')})`, 'the edit dialog');
  assert(await evalExpr(pageSend, `${el('edit-image-submit')}.disabled === true`), 'Edit is disabled without an instruction');
  await evalExpr(pageSend, `(${el('edit-image-instruction')}.focus(), true)`);
  await pageSend('Input.insertText', { text: INSTRUCTION });
  await shot('94_ai_edit_dialog.png');
  await clickTestId(pageSend, 'edit-image-submit');
  await waitForExpr(pageSend, `!${el('edit-image-dialog')} && Boolean(${el(`image-job-progress-${id}`)})`, 'the dialog to close and the progress to show');
  const asked = await evalExpr(pageSend, `window.__e2eFakeImageService.edits.map((e) => ({ instruction: e.instruction, mimeType: e.image.mimeType, base64: e.image.base64 }))`);
  assert(asked.length === 1 && asked[0].instruction === INSTRUCTION && asked[0].mimeType === 'image/png' && asked[0].base64.length > 100, 'The service gets the original picture and the instruction', asked.map((a) => a.instruction));
  let state = await evalExpr(pageSend, imageState(id));
  assert(!state.data.pendingImage && state.undo === first.undo, 'Nothing changes while editing', state);
  await evalExpr(pageSend, `(window.__e2eImageRelease(), true)`);
  await waitForExpr(pageSend, `Boolean(${el(`pending-image-done-${id}`)}) && Boolean(${el(`pending-image-compare-${id}`)})`, 'the done mark and Compare');
  state = await evalExpr(pageSend, imageState(id));
  assert(state.pageObjects === first.pageObjects && state.data.assetId === first.data.assetId, 'No new object; the original is unchanged', state);
  assert(state.data.pendingImage?.naturalWidth === 108 && state.data.pendingImage?.naturalHeight === 192, 'The edited image is pending', state.data.pendingImage);
  assert(state.undo === first.undo + 1, 'Editing is one Undo step', state);
  await shot('94_ai_edit_pending.png');
  console.log('  \u2713 Edit with AI sends original + instruction and leaves a pending new image');

  // Editing again with a pending image asks first.
  await clickTestId(pageSend, 'action-image-edit');
  await waitForExpr(pageSend, `Boolean(${el('edit-image-dialog')})`, 'the edit dialog again');
  await evalExpr(pageSend, `(${el('edit-image-instruction')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'again' });
  await clickTestId(pageSend, 'edit-image-submit');
  await waitForExpr(pageSend, `Boolean(${el('replace-pending-dialog')})`, 'the "a new image is pending" question');
  await clickTestId(pageSend, 'replace-pending-cancel');
  await waitForExpr(pageSend, `!${el('replace-pending-dialog')}`, 'the question to close');
  assert((await evalExpr(pageSend, `window.__e2eFakeImageService.edits.length`)) === 1, 'Cancelling the question calls nothing');
  console.log('  \u2713 A pending image is confirmed before editing again');

  // Compare and choose the new image.
  const pendingAsset = state.data.pendingImage.assetId;
  await clickTestId(pageSend, `pending-image-compare-${id}`);
  await waitForExpr(pageSend, `Boolean(${el('compare-images-choose')})`, 'the compare dialog');
  await clickTestId(pageSend, 'compare-images-choose');
  await waitForExpr(pageSend, `!${el('compare-images-dialog')}`, 'the compare dialog to close');
  state = await evalExpr(pageSend, imageState(id));
  assert(state.data.assetId === pendingAsset && !state.data.pendingImage, 'The edited image replaced the original', state);
  assert(state.width === first.width && state.height === Math.round(first.width * (192 / 108)), 'Width kept, height follows the new shape', state);
  console.log('  \u2713 Compare, then choose the edited image');

  // An imported Image (no description) can be edited but not regenerated; the context menu offers it too.
  const importedId = await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    const n = s.nodes['${id}'];
    const { aiImage, ...data } = n.data;
    const nid = s.addNode({ type: 'image', position: { x: n.position.x + 400, y: n.position.y }, width: n.width, height: n.height, data });
    s.setSelectedNodes([nid]);
    return nid;
  })()`);
  await waitForExpr(pageSend, `Boolean(${el('action-image-edit')}) && !${el('action-image-regenerate')}`, 'Edit (and no Regenerate) for an imported Image');
  // Failing service: the original stays and the error shows on the Image.
  await evalExpr(pageSend, `(window.__e2eEditFails = true, true)`);
  await clickTestId(pageSend, 'action-image-edit');
  await waitForExpr(pageSend, `Boolean(${el('edit-image-dialog')})`, 'the edit dialog for the imported Image');
  await evalExpr(pageSend, `(${el('edit-image-instruction')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'bluer' });
  await clickTestId(pageSend, 'edit-image-submit');
  await waitForExpr(pageSend, `Boolean(${el(`image-job-progress-${importedId}`)})`, 'the imported Image edit to start');
  const before = await evalExpr(pageSend, imageState(importedId));
  await evalExpr(pageSend, `(window.__e2eImageRelease(), true)`);
  await waitForExpr(pageSend, `Boolean(document.querySelector('[data-testid^="image-job-error-${importedId}"], [data-testid="image-job-error-${importedId}"]'))`, 'the error on the Image');
  state = await evalExpr(pageSend, imageState(importedId));
  assert(!state.data.pendingImage && state.undo === before.undo && state.data.assetId === before.data.assetId, 'A failed edit leaves the original alone', state);
  await evalExpr(pageSend, `(window.__e2eEditFails = false, true)`);
  console.log('  \u2713 An imported Image can be edited; a failure leaves it unchanged and shows the error');

  // Right-click offers it too; a locked Image cannot be edited.
  await evalExpr(pageSend, `(${STORE}.getState().setNodeLocked('${importedId}', true), true)`);
  await waitForExpr(pageSend, `${el('action-image-edit')}?.disabled === true`, 'Edit to be disabled while locked');
  await evalExpr(pageSend, `(${STORE}.getState().setNodeLocked('${importedId}', false), true)`);
  await waitForExpr(pageSend, `${el('action-image-edit')}?.disabled === false`, 'Edit to be enabled again');
  const nodeBox = await evalExpr(pageSend, `(() => { const r = ${el(`image-node-${importedId}`)}?.getBoundingClientRect(); return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  assert(nodeBox, 'The imported Image is on screen');
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: nodeBox.x, y: nodeBox.y, button: 'right', clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: nodeBox.x, y: nodeBox.y, button: 'right', clickCount: 1 });
  await waitForExpr(pageSend, `Boolean(${el('context-edit-image')})`, 'the context menu item');
  await clickTestId(pageSend, 'context-edit-image');
  await waitForExpr(pageSend, `Boolean(${el('edit-image-dialog')})`, 'the dialog from the context menu');
  await clickTestId(pageSend, 'edit-image-cancel');
  await waitForExpr(pageSend, `!${el('edit-image-dialog')}`, 'the dialog to close');
  console.log('  \u2713 The context menu offers it; a locked Image cannot be edited');

  await evalExpr(pageSend, `(() => {
    ${STORE}.getState().setSelectedNodes([]);
    window.__CREATIVE_NEURO_AI__.setImageService(null);
    delete window.__e2eFakeImageService;
    delete window.__e2eImageRelease;
    delete window.__e2eEditFails;
    return true;
  })()`);
}
