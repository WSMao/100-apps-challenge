/**
 * E2E Step 89 (#292, spec #252): generating an image from the toolbar. A fake image service (page test
 * hook `window.__CREATIVE_NEURO_AI__.setImageService`) answers with a real 192×108 (16:9) PNG. Real clicks open
 * the dialog, pick 16:9 and "Flat icon", and generate: progress shows, then the done mark, and an
 * `Image` with the image is on the Page, remembering its description and settings. A second run is
 * cancelled and adds nothing. Escape closes the dialog.
 */
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { clickAt, dispatchKey, evalExpr, sleep, waitForExpr } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const PROMPT = 'a red fox sleeping in the snow';

/** A real, decodable `width`×`height` RGB PNG (an indigo fill), as base64. */
export function solidPngBase64(width, height) {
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
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const rows = Buffer.alloc((1 + width * 3) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set([79, 70, 229], y * (1 + width * 3) + 1 + x * 3);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

/** Waits for `window.__e2eImageRelease()` before answering, so the progress state can be seen; honours abort. */
const fakeImageService = (base64) => `{
  calls: [],
  generate(request, { signal } = {}) {
    this.calls.push(request);
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(new DOMException('The generation was cancelled.', 'AbortError'));
      if (signal?.aborted) return onAbort();
      signal?.addEventListener('abort', onAbort, { once: true });
      window.__e2eImageRelease = () => resolve({ mimeType: 'image/png', base64: ${JSON.stringify(base64)} });
    });
  },
  async edit() { throw new Error('not used'); },
}`;

const imagesOnPage = `(() => {
  const s = ${STORE}.getState();
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]).filter((n) => n?.type === 'image')
    .map((n) => ({ id: n.id, width: n.width, height: n.height, data: n.data }));
})()`;

async function clickTestId(pageSend, testId) {
  const box = await evalExpr(pageSend, `(() => { const r = ${el(testId)}?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
  assert(box, `"${testId}" is on screen`);
  await clickAt(pageSend, box.x, box.y);
}

export async function runStep89AiGenerateImage(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 89] Verifying image generation from the toolbar with a fake image service (#292)...');
  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI image E2E'));
    s.setSelectedNodes([]);
    return true;
  })()`);
  await sleep(200);
  await evalExpr(pageSend, `(window.__e2eFakeImageService = ${fakeImageService(solidPngBase64(192, 108))}, window.__CREATIVE_NEURO_AI__.setImageService(window.__e2eFakeImageService), true)`);

  // Toolbar → dialog with description, ratio and style.
  await clickTestId(pageSend, 'toolbar-generate-image');
  await waitForExpr(pageSend, `Boolean(${el('generate-image-dialog')})`, 'the generate dialog to open');
  const choices = await evalExpr(pageSend, `({
    ratios: [...document.querySelectorAll('[data-testid^="generate-image-ratio-"]')].map((b) => b.textContent.trim()),
    styles: [...document.querySelectorAll('[data-testid^="generate-image-style-"]')].length,
    submitDisabled: ${el('generate-image-submit')}.disabled,
  })`);
  assert(choices.ratios.join() === '1:1,16:9,9:16,4:3' && choices.styles === 5, 'The dialog offers the 4 ratios and 5 styles', choices);
  assert(choices.submitDisabled, 'Generate is disabled until there is a description', choices);

  await evalExpr(pageSend, `(${el('generate-image-prompt')}.focus(), true)`);
  await pageSend('Input.insertText', { text: PROMPT });
  await clickTestId(pageSend, 'generate-image-ratio-16x9');
  await clickTestId(pageSend, 'generate-image-style-flat-icon');
  await clickTestId(pageSend, 'generate-image-submit');

  // Progress while generating; nothing on the canvas yet.
  await waitForExpr(pageSend, `Boolean(${el('generate-image-progress')}) && Boolean(${el('generate-image-cancel')})`, 'the progress hint and Cancel');
  assert((await evalExpr(pageSend, imagesOnPage)).length === 0, 'Nothing is added while generating');
  const asked = await evalExpr(pageSend, `window.__e2eFakeImageService.calls`);
  assert(asked.length === 1 && asked[0].prompt === PROMPT && asked[0].aspectRatio === '16:9' && asked[0].style === 'flat-icon', 'The service is asked with the description and settings', asked);
  if (screenshotsDir) {
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '89_ai_generate_image_progress.png'), Buffer.from(shot.result.data, 'base64'));
  }
  console.log('  ✓ The toolbar opens the dialog; generating shows progress and can be cancelled');

  // Done: the done mark, and one Image on the Page, selected, showing the image.
  await evalExpr(pageSend, `(window.__e2eImageRelease(), true)`);
  await waitForExpr(pageSend, `Boolean(${el('generate-image-done')})`, 'the done mark');
  const images = await evalExpr(pageSend, imagesOnPage);
  assert(images.length === 1, 'One Image is on the Page', images);
  const [image] = images;
  assert(image.data.assetId && image.data.naturalWidth === 192 && image.data.naturalHeight === 108, 'The Image shows the stored generated image', image);
  assert(Math.abs(image.width / image.height - 16 / 9) < 0.02, 'The Image has the image proportions', image);
  assert(
    JSON.stringify(image.data.aiImage) === JSON.stringify({ prompt: PROMPT, aspectRatio: '16:9', style: 'flat-icon' }),
    'The Image remembers its description and settings',
    image.data.aiImage,
  );
  assert((await evalExpr(pageSend, `${STORE}.getState().selectedNodeIds`)).includes(image.id), 'The new Image is selected');
  await waitForExpr(
    pageSend,
    `(() => { const img = document.querySelector('.react-flow__node[data-id="${image.id}"] img'); return Boolean(img && img.complete && img.naturalWidth === 192); })()`,
    'the generated image to show on the canvas',
  );
  if (screenshotsDir) {
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '89_ai_generate_image_done.png'), Buffer.from(shot.result.data, 'base64'));
  }
  console.log('  ✓ Done mark; the Image is on the Page with the generated picture and its description and settings');

  // Generate another, then cancel: nothing more is added.
  await clickTestId(pageSend, 'generate-image-submit');
  await waitForExpr(pageSend, `Boolean(${el('generate-image-cancel')})`, 'a second generation to start');
  await clickTestId(pageSend, 'generate-image-cancel');
  await waitForExpr(pageSend, `${el('generate-image-dialog')}?.dataset.phase === 'idle'`, 'the cancelled generation to end');
  await sleep(200);
  assert((await evalExpr(pageSend, imagesOnPage)).length === 1, 'A cancelled generation adds nothing');
  console.log('  ✓ A cancelled generation adds nothing');

  await dispatchKey(pageSend, { key: 'Escape', code: 'Escape', keyCode: 27 });
  await waitForExpr(pageSend, `!${el('generate-image-dialog')}`, 'Escape to close the dialog');

  await evalExpr(pageSend, `(() => {
    ${STORE}.getState().setSelectedNodes([]);
    window.__CREATIVE_NEURO_AI__.setImageService(null);
    delete window.__e2eFakeImageService;
    delete window.__e2eImageRelease;
    return true;
  })()`);
}
