/**
 * E2E Step 93 (#288, spec #252): regenerating an AI-generated Image gives it a pending new image.
 * A fake image service (page test hook `setImageService`) answers with real PNGs: the first image is 192x108,
 * the regenerated ones 108x192. Real clicks: select the Image, press "Regenerate", see the progress, then the
 * done mark and the new image offset over the original; open the side-by-side compare and choose the new image
 * (the height follows the new shape). Regenerate again, then once more asks to confirm before replacing the
 * pending image; discarding returns to the original only. A locked Image offers no regenerate. Console errors
 * fail the whole run (run-e2e.mjs).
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

/** The first call answers `first`; the later ones `later`. Each waits for `window.__e2eImageRelease()`; honours abort. */
const fakeImageService = (first, later) => `{
  calls: [],
  generate(request, { signal } = {}) {
    const answer = this.calls.length === 0 ? ${JSON.stringify(first)} : ${JSON.stringify(later)};
    this.calls.push(request);
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(new DOMException('The generation was cancelled.', 'AbortError'));
      if (signal?.aborted) return onAbort();
      signal?.addEventListener('abort', onAbort, { once: true });
      window.__e2eImageRelease = () => resolve({ mimeType: 'image/png', base64: answer });
    });
  },
  async edit() { throw new Error('not used'); },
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

export async function runStep93AiRegeneratePendingImage(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 93] Verifying regenerate, the pending new image and the side-by-side compare (#288)...');
  const shot = async (name) => {
    if (!screenshotsDir) return;
    const result = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, name), Buffer.from(result.result.data, 'base64'));
  };
  const rect = (testId) => evalExpr(pageSend, `(() => { const r = ${el(testId)}?.getBoundingClientRect(); return r && { left: r.left, top: r.top, width: r.width, height: r.height }; })()`);

  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI regenerate E2E'));
    s.setSelectedNodes([]);
    return true;
  })()`);
  await sleep(200);
  const original = solidPngBase64(192, 108, [79, 70, 229]);
  const redo = solidPngBase64(108, 192, [225, 29, 72]);
  await evalExpr(pageSend, `(window.__e2eFakeImageService = ${fakeImageService(original, redo)}, window.__CREATIVE_NEURO_AI__.setImageService(window.__e2eFakeImageService), true)`);

  // An AI-generated Image to work with (the same dialog as Step 89).
  await clickTestId(pageSend, 'toolbar-generate-image');
  await waitForExpr(pageSend, `Boolean(${el('generate-image-dialog')})`, 'the generate dialog to open');
  await evalExpr(pageSend, `(${el('generate-image-prompt')}.focus(), true)`);
  await pageSend('Input.insertText', { text: PROMPT });
  await clickTestId(pageSend, 'generate-image-submit');
  await waitForExpr(pageSend, `Boolean(${el('generate-image-progress')})`, 'the first generation to start');
  await evalExpr(pageSend, `(window.__e2eImageRelease(), true)`);
  await waitForExpr(pageSend, `Boolean(${el('generate-image-done')})`, 'the first image to be added');
  await clickTestId(pageSend, 'generate-image-close');
  await waitForExpr(pageSend, `!${el('generate-image-dialog')}`, 'the dialog to close');
  const id = await evalExpr(pageSend, `${STORE}.getState().selectedNodeIds[0]`);
  assert(id, 'The generated Image is selected');
  const first = await evalExpr(pageSend, imageState(id));
  const objects = first.pageObjects;
  await waitForExpr(pageSend, `Boolean(${el('action-image-regenerate')})`, 'the Regenerate button in the Image bar');

  // Regenerate: progress, then the new image offset over the original with the done mark.
  const undoBefore = first.undo;
  await clickTestId(pageSend, 'action-image-regenerate');
  await waitForExpr(pageSend, `Boolean(${el(`image-job-progress-${id}`)}) && Boolean(${el(`image-job-cancel-${id}`)})`, 'the progress cover and Cancel');
  let state = await evalExpr(pageSend, imageState(id));
  assert(!state.data.pendingImage && state.pageObjects === objects && state.undo === undoBefore, 'Nothing changes while generating', state);
  const asked = await evalExpr(pageSend, `window.__e2eFakeImageService.calls`);
  assert(
    asked.length === 2 && asked[1].prompt === asked[0].prompt && asked[0].prompt.includes(PROMPT) && asked[1].aspectRatio === asked[0].aspectRatio && asked[1].style === asked[0].style,
    'The service is asked again with the remembered description and settings',
    asked,
  );
  await shot('93_ai_regenerate_progress.png');
  await evalExpr(pageSend, `(window.__e2eImageRelease(), true)`);
  await waitForExpr(pageSend, `Boolean(${el(`pending-image-done-${id}`)}) && Boolean(${el(`pending-image-compare-${id}`)})`, 'the done mark and Compare');
  state = await evalExpr(pageSend, imageState(id));
  assert(state.pageObjects === objects, 'No new object is added', state);
  assert(state.data.assetId === first.data.assetId && state.height === first.height, 'The original is unchanged', state);
  assert(state.data.pendingImage?.assetId && state.data.pendingImage.naturalWidth === 108 && state.data.pendingImage.naturalHeight === 192, 'The new image is pending', state.data.pendingImage);
  assert(state.undo === undoBefore + 1, 'Generating the new image is one Undo step', state);
  const nodeBox = await rect(`image-node-${id}`);
  const pendingBox = await rect(`pending-image-${id}`);
  assert(pendingBox.left > nodeBox.left && pendingBox.top > nodeBox.top && pendingBox.left - nodeBox.left < nodeBox.width / 2, 'The new image sits offset on both axes over the original', { nodeBox, pendingBox });
  await waitForExpr(pageSend, `(() => { const i = ${el(`pending-image-img-${id}`)}; return Boolean(i && i.complete && i.naturalWidth === 108); })()`, 'the pending image to show');
  await shot('93_ai_regenerate_pending.png');
  console.log('  ✓ Regenerate shows progress, then the done mark and the offset new image; no new object');

  // Compare side by side, then choose the new image.
  await clickTestId(pageSend, `pending-image-compare-${id}`);
  await waitForExpr(pageSend, `Boolean(${el('compare-images-dialog')})`, 'the compare dialog');
  await waitForExpr(
    pageSend,
    `(() => { const a = ${el('compare-images-original')}; const b = ${el('compare-images-new')}; return Boolean(a && b && a.complete && b.complete && a.naturalWidth === 192 && b.naturalWidth === 108); })()`,
    'both images to show whole in the compare dialog',
  );
  await shot('93_ai_regenerate_compare.png');
  await clickTestId(pageSend, 'compare-images-close');
  await waitForExpr(pageSend, `!${el('compare-images-dialog')}`, 'the compare dialog to close');
  assert((await evalExpr(pageSend, imageState(id))).data.pendingImage, 'Closing the compare dialog decides nothing');
  await clickTestId(pageSend, `pending-image-compare-${id}`);
  await waitForExpr(pageSend, `Boolean(${el('compare-images-choose')}) && Boolean(${el('compare-images-discard')})`, 'the compare buttons');
  const pendingAsset = state.data.pendingImage.assetId;
  const undoMid = (await evalExpr(pageSend, imageState(id))).undo;
  await clickTestId(pageSend, 'compare-images-choose');
  await waitForExpr(pageSend, `!${el('compare-images-dialog')}`, 'the compare dialog to close after choosing');
  state = await evalExpr(pageSend, imageState(id));
  assert(state.data.assetId === pendingAsset && !state.data.pendingImage, 'The new image replaced the original', state);
  assert(JSON.stringify(state.position) === JSON.stringify(first.position) && state.width === first.width, 'Top-left corner and width are unchanged', state);
  assert(state.height === Math.round(first.width * (192 / 108)), 'The height follows the new picture shape', state);
  assert(state.undo === undoMid + 1 && state.pageObjects === objects, 'Choosing is one Undo step', state);
  assert(!(await evalExpr(pageSend, `Boolean(${el(`pending-image-${id}`)})`)), 'The pending overlay is gone');
  console.log('  ✓ Compare shows both images whole; choosing the new image keeps corner and width, height follows the shape');

  // Regenerate twice: the second asks first; cancelling keeps the pending image, confirming replaces it.
  await clickTestId(pageSend, 'action-image-regenerate');
  await waitForExpr(pageSend, `Boolean(${el(`image-job-progress-${id}`)})`, 'the second regenerate to start');
  await evalExpr(pageSend, `(window.__e2eImageRelease(), true)`);
  await waitForExpr(pageSend, `Boolean(${el(`pending-image-done-${id}`)})`, 'the second pending image');
  const firstPending = (await evalExpr(pageSend, imageState(id))).data.pendingImage.assetId;
  const callsBefore = (await evalExpr(pageSend, `window.__e2eFakeImageService.calls.length`));
  await clickTestId(pageSend, 'action-image-regenerate');
  await waitForExpr(pageSend, `Boolean(${el('replace-pending-dialog')})`, 'the "a new image is pending" question');
  assert((await evalExpr(pageSend, `${el('replace-pending-dialog')}.textContent`)).includes('Regenerate'), 'The question is shown');
  await clickTestId(pageSend, 'replace-pending-cancel');
  await waitForExpr(pageSend, `!${el('replace-pending-dialog')}`, 'the question to close');
  assert((await evalExpr(pageSend, `window.__e2eFakeImageService.calls.length`)) === callsBefore, 'Cancelling the question calls nothing');
  assert((await evalExpr(pageSend, imageState(id))).data.pendingImage.assetId === firstPending, 'Cancelling keeps the pending image');
  await clickTestId(pageSend, 'action-image-regenerate');
  await waitForExpr(pageSend, `Boolean(${el('replace-pending-confirm')})`, 'the question again');
  await clickTestId(pageSend, 'replace-pending-confirm');
  await waitForExpr(pageSend, `Boolean(${el(`image-job-progress-${id}`)})`, 'the confirmed regenerate to start');
  await evalExpr(pageSend, `(window.__e2eImageRelease(), true)`);
  await waitForExpr(pageSend, `(${STORE}.getState().nodes['${id}'].data.pendingImage?.assetId ?? '${firstPending}') !== '${firstPending}'`, 'the pending image to be replaced');
  state = await evalExpr(pageSend, imageState(id));
  assert(state.pageObjects === objects, 'Still only the original and one new image', state);
  console.log('  ✓ Regenerating with a pending image asks first; confirming replaces it');

  // A locked Image offers no regenerate and cannot choose; unlocked, discard returns to the original only.
  await evalExpr(pageSend, `(${STORE}.getState().setNodeLocked('${id}', true), true)`);
  await waitForExpr(pageSend, `${el('action-image-regenerate')}?.disabled === true`, 'Regenerate to be disabled while locked');
  await clickTestId(pageSend, `pending-image-compare-${id}`);
  await waitForExpr(pageSend, `${el('compare-images-choose')}?.disabled === true && ${el('compare-images-discard')}?.disabled === true`, 'choose and discard to be disabled while locked');
  await clickTestId(pageSend, 'compare-images-close');
  await evalExpr(pageSend, `(${STORE}.getState().setNodeLocked('${id}', false), true)`);
  await waitForExpr(pageSend, `${el('action-image-regenerate')}?.disabled === false`, 'Regenerate to be enabled again');
  const keep = (await evalExpr(pageSend, imageState(id))).data.assetId;
  await clickTestId(pageSend, `pending-image-compare-${id}`);
  await waitForExpr(pageSend, `${el('compare-images-discard')}?.disabled === false`, 'discard to be enabled');
  await clickTestId(pageSend, 'compare-images-discard');
  await waitForExpr(pageSend, `!${el('compare-images-dialog')}`, 'the dialog to close after discarding');
  state = await evalExpr(pageSend, imageState(id));
  assert(!state.data.pendingImage && state.data.assetId === keep && state.pageObjects === objects, 'Discarding returns to the original only', state);
  console.log('  ✓ A locked Image cannot regenerate, choose or discard; discarding returns to the original');

  await evalExpr(pageSend, `(() => {
    ${STORE}.getState().setSelectedNodes([]);
    window.__CREATIVE_NEURO_AI__.setImageService(null);
    delete window.__e2eFakeImageService;
    delete window.__e2eImageRelease;
    return true;
  })()`);
}
