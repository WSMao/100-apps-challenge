/**
 * E2E Step 100 (#308, spec #253): conversion failures, Retry, delete cancels, several Images at once. A fake recognizer (page
 * test hook `setRecognizer`) fails or answers when the step says so. Image A fails: error icon with the reason on hover (not the
 * developer text), Retry converts it. Image B converts at the same time with its own spinner; deleting B aborts its recognizer
 * call and leaves nothing behind. Console errors fail the run.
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


/** Each call waits in `pending`; the step settles it with `answer(i)` / `fail(i)`; abort is counted. */
const FAKE_RECOGNIZER = `{
  pending: [],
  aborted: 0,
  recognize(request, { signal } = {}) {
    return new Promise((resolve, reject) => {
      signal?.addEventListener('abort', () => { this.aborted++; reject(new DOMException('cancelled', 'AbortError')); }, { once: true });
      this.pending.push({
        answer: () => resolve({ kind: 'diagram', direction: 'LR', nodes: [{ id: 'a', text: 'One', shape: 'rectangle' }, { id: 'b', text: 'Two', shape: 'rectangle' }], edges: [{ from: 'a', to: 'b', directed: true }], groups: [] }),
        fail: () => reject(new Error('DEV-secret-detail')),
      });
    });
  },
}`;

async function clickTestId(pageSend, testId) {
  const box = await evalExpr(pageSend, `(() => { const r = ${el(testId)}?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
  assert(box, `"${testId}" is on screen`);
  await clickAt(pageSend, box.x, box.y);
}

async function makeImage(pageSend) {
  await clickTestId(pageSend, 'toolbar-generate-image');
  await waitForExpr(pageSend, `Boolean(${el('generate-image-dialog')})`, 'the generate dialog to open');
  await evalExpr(pageSend, `(${el('generate-image-prompt')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'a flowchart' });
  await clickTestId(pageSend, 'generate-image-submit');
  await waitForExpr(pageSend, `Boolean(${el('generate-image-done')})`, 'the image to be added');
  await clickTestId(pageSend, 'generate-image-close');
  await waitForExpr(pageSend, `!${el('generate-image-dialog')}`, 'the dialog to close');
  const id = await evalExpr(pageSend, `${STORE}.getState().selectedNodeIds[0]`);
  assert(id, 'The Image is selected');
  return id;
}

async function startConversion(pageSend, id) {
  const box = await evalExpr(pageSend, `(() => { const r = ${el(`image-node-${id}`)}?.getBoundingClientRect(); return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  assert(box, 'The Image is on screen');
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'right', clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'right', clickCount: 1 });
  await waitForExpr(pageSend, `Boolean(${el('context-convert-image')})`, 'the "Image to graphic" menu entry');
  await clickTestId(pageSend, 'context-convert-image');
  await waitForExpr(pageSend, `Boolean(${el('context-convert-image-diagram')})`, 'the Diagram submenu item');
  await clickTestId(pageSend, 'context-convert-image-diagram');
  await waitForExpr(pageSend, `Boolean(${el(`convert-image-progress-${id}`)})`, 'the converting spinner');
}

export async function runStep100AiConversionFailures(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 100] Verifying conversion failure, Retry, delete cancels, parallel Images (#308)...');
  const shot = async (name) => {
    if (!screenshotsDir) return;
    const result = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, name), Buffer.from(result.result.data, 'base64'));
  };
  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI convert failures E2E'));
    s.setSelectedNodes([]);
    return true;
  })()`);
  await sleep(200);
  const picture = solidPngBase64(192, 108, [79, 70, 229]);
  await evalExpr(pageSend, `(window.__e2eFakeImageService = { async generate() { return { mimeType: 'image/png', base64: ${JSON.stringify(picture)} }; }, async edit() { throw new Error('unused'); } }, window.__CREATIVE_NEURO_AI__.setImageService(window.__e2eFakeImageService), window.__e2eRecognizer = ${FAKE_RECOGNIZER}, window.__CREATIVE_NEURO_AI__.setRecognizer(window.__e2eRecognizer), true)`);

  const a = await makeImage(pageSend);
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([])`);
  const b = await makeImage(pageSend);
  assert(a !== b, 'Two different Images');
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([])`);
  const undoBefore = await evalExpr(pageSend, `${STORE}.temporal.getState().pastStates.length`);

  // 1. A fails: error icon, the reason on hover (not the developer text), Retry and Dismiss.
  await startConversion(pageSend, a);
  await evalExpr(pageSend, 'window.__e2eRecognizer.pending[0].fail()');
  await waitForExpr(pageSend, `Boolean(${el(`convert-image-error-icon-${a}`)})`, 'the error icon on Image A');
  const reason = await evalExpr(pageSend, `${el(`convert-image-error-icon-${a}`)}.title`);
  assert(reason && !reason.includes('DEV-secret-detail'), 'Hovering the error shows a clear reason, not the developer text', reason);
  assert(await evalExpr(pageSend, `Boolean(${el(`convert-image-retry-${a}`)}) && Boolean(${el(`convert-image-dismiss-${a}`)})`), 'Retry and Dismiss are there');
  await shot('100_convert_failed.png');
  console.log(`  \u2713 A failed conversion shows an error icon with the reason on hover ("${reason}") plus Retry`);

  // 2. B converts at the same time (own spinner) while A shows its error.
  await startConversion(pageSend, b);
  assert(await evalExpr(pageSend, `Boolean(${el(`convert-image-error-${a}`)}) && Boolean(${el(`convert-image-progress-${b}`)})`), 'A shows the error while B shows the spinner');

  // 3. Retry A: spinner again, then Converted. Meanwhile B is untouched.
  await clickTestId(pageSend, `convert-image-retry-${a}`);
  await waitForExpr(pageSend, `Boolean(${el(`convert-image-progress-${a}`)})`, 'the spinner after Retry');
  await evalExpr(pageSend, 'window.__e2eRecognizer.pending[2].answer()');
  await waitForExpr(pageSend, `Boolean(${el(`convert-image-done-${a}`)})`, 'Image A to be converted');
  assert(await evalExpr(pageSend, `Boolean(${el(`convert-image-progress-${b}`)})`), 'B is still converting');
  await shot('100_convert_parallel.png');
  console.log('  \u2713 Retry converts the Image again; another Image keeps its own state at the same time');

  // 4. Deleting B while it converts aborts its recognizer call and leaves nothing behind.
  await evalExpr(pageSend, `${STORE}.getState().batchDelete([${JSON.stringify(b)}])`);
  await waitForExpr(pageSend, `window.__e2eRecognizer.aborted === 1 && !${el(`convert-image-progress-${b}`)}`, 'the recognizer call of B to be aborted');
  const left = await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); return { hasB: Boolean(s.nodes[${JSON.stringify(b)}]), hasA: Boolean(s.nodes[${JSON.stringify(a)}]) }; })()`);
  assert(!left.hasB && left.hasA, 'B is deleted, A remains', left);
  const undoAfter = await evalExpr(pageSend, `${STORE}.temporal.getState().pastStates.length`);
  assert(undoAfter === undoBefore + 1, 'Only the deletion is an Undo step', { undoBefore, undoAfter });
  console.log('  \u2713 Deleting an Image that is converting cancels its conversion');

  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setImageService(null), window.__CREATIVE_NEURO_AI__.setRecognizer(null), delete window.__e2eFakeImageService, delete window.__e2eRecognizer, true)`);
}
