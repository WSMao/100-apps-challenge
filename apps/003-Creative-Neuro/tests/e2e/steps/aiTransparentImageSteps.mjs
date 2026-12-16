/**
 * E2E Step 90 (#285, spec #252): a transparent background for generated images. The fake image service
 * answers with a real 192x108 fully transparent RGBA PNG. Ticking "Transparent background" in the dialog
 * sends `transparent: true`, the Image remembers it, and the Image node paints no fill behind the picture
 * (a transparent PNG is not shown on white; new Images default to backgroundColor 'transparent'). Without the tick `transparent` is not recorded.
 */
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { clickAt, evalExpr, dispatchKey, sleep, waitForExpr } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;

/** A real, decodable `width`×`height` RGBA PNG (fully transparent), as base64. */
function transparentPngBase64(width, height) {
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
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  const rows = Buffer.alloc((1 + width * 4) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set([79, 70, 229, 0], y * (1 + width * 4) + 1 + x * 4);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

const fakeImageService = (base64) => `{
  calls: [],
  async generate(request) { this.calls.push(request); return { mimeType: 'image/png', base64: ${JSON.stringify(base64)} }; },
  async edit() { throw new Error('not used'); },
}`;

const imagesOnPage = `(() => {
  const s = ${STORE}.getState();
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]).filter((n) => n?.type === 'image')
    .map((n) => ({ id: n.id, data: n.data }));
})()`;

async function clickTestId(pageSend, testId) {
  const box = await evalExpr(pageSend, `(() => { const r = ${el(testId)}?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
  assert(box, `"${testId}" is on screen`);
  await clickAt(pageSend, box.x, box.y);
}

export async function runStep90AiTransparentImage(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 90] Verifying the transparent background option for generated images (#285)...');
  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI transparent E2E'));
    s.setSelectedNodes([]);
    return true;
  })()`);
  await sleep(200);
  await evalExpr(pageSend, `(window.__e2eFakeImageService = ${fakeImageService(transparentPngBase64(192, 108))}, window.__CREATIVE_NEURO_AI__.setImageService(window.__e2eFakeImageService), true)`);

  await clickTestId(pageSend, 'toolbar-generate-image');
  await waitForExpr(pageSend, `Boolean(${el('generate-image-dialog')})`, 'the generate dialog to open');
  assert(await evalExpr(pageSend, `${el('generate-image-transparent')}?.checked === false`), 'Transparent background starts unticked');
  await evalExpr(pageSend, `(${el('generate-image-prompt')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'a sticker of a fox' });

  // Transparent: ticked.
  await clickTestId(pageSend, 'generate-image-transparent');
  await clickTestId(pageSend, 'generate-image-submit');
  await waitForExpr(pageSend, `Boolean(${el('generate-image-done')})`, 'the done mark');
  let images = await evalExpr(pageSend, imagesOnPage);
  assert(images.length === 1 && images[0].data.aiImage.transparent === true, 'The Image remembers the transparent background', images);
  const asked = await evalExpr(pageSend, `window.__e2eFakeImageService.calls`);
  assert(asked[0].transparent === true, 'The service is asked for a transparent background', asked);
  const first = images[0].id;
  await waitForExpr(pageSend, `Boolean(${el(`image-node-${first}`)})`, 'the Image node to render');
  const fill = await evalExpr(pageSend, `getComputedStyle(${el(`image-node-${first}`)}).backgroundColor`);
  assert(fill === 'rgba(0, 0, 0, 0)', 'The transparent Image has no fill behind it', fill);
  if (screenshotsDir) {
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '90_ai_transparent_image.png'), Buffer.from(shot.result.data, 'base64'));
  }
  console.log('  \u2713 A transparent generation is requested, remembered, and shown without a fill');

  // Not transparent: untick, generate again; the normal backing stays.
  await clickTestId(pageSend, 'generate-image-transparent');
  await clickTestId(pageSend, 'generate-image-submit');
  await waitForExpr(pageSend, `(${imagesOnPage}).length === 2`, 'the second Image');
  images = await evalExpr(pageSend, imagesOnPage);
  const second = images.find((image) => image.id !== first);
  assert(second.data.aiImage.transparent === undefined, 'An ordinary generation does not record transparent', second.data.aiImage);
  console.log('  \u2713 Unticked: the request and the Image do not record transparent');

  await dispatchKey(pageSend, { key: 'Escape', code: 'Escape', keyCode: 27 });
  await waitForExpr(pageSend, `!${el('generate-image-dialog')}`, 'Escape to close the dialog');
  await evalExpr(pageSend, `(() => {
    ${STORE}.getState().setSelectedNodes([]);
    window.__CREATIVE_NEURO_AI__.setImageService(null);
    delete window.__e2eFakeImageService;
    return true;
  })()`);
}
