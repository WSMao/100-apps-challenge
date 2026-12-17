/**
 * E2E Step 91 (#286, spec #252): right-click an empty spot of the canvas, choose "生成圖片", and the same
 * generate dialog opens; the generated Image's top-left corner lands on the clicked Page position
 * (not a free spot), in one Undo step. Uses a fake image service (192×108 PNG).
 */
import { clickAt, evalExpr, sleep, waitForExpr, dispatchKey } from './cdpHelpers.mjs';
import zlib from 'node:zlib';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;

/** A real, decodable `width`×`height` RGB PNG (an indigo fill), as base64. */
function solidPngBase64(width, height) {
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

const fakeImageService = (base64) => `{
  async generate() { return { mimeType: 'image/png', base64: ${JSON.stringify(base64)} }; },
  async edit() { throw new Error('not used'); },
}`;

const imagesOnPage = `(() => {
  const s = ${STORE}.getState();
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]).filter((n) => n?.type === 'image')
    .map((n) => ({ id: n.id, x: n.position.x, y: n.position.y }));
})()`;

export async function runStep91AiContextMenuGenerate(pageSend) {
  console.log('\n[E2E Step 91] Verifying right-click "Generate image" places the Image at the click (#286)...');
  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI image menu E2E'));
    s.setSelectedNodes([]);
    return true;
  })()`);
  await sleep(200);
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setImageService(${fakeImageService(solidPngBase64(192, 108))}), true)`);

  // An empty spot, and the Page position it maps to.
  const spot = await evalExpr(pageSend, `(() => {
    const pane = document.querySelector('.react-flow__pane').getBoundingClientRect();
    const t = new DOMMatrixReadOnly(getComputedStyle(document.querySelector('.react-flow__viewport')).transform);
    const x = Math.round(pane.left + pane.width * 0.4), y = Math.round(pane.top + pane.height * 0.5);
    return { x, y, flowX: (x - pane.left - t.e) / t.a, flowY: (y - pane.top - t.f) / t.d };
  })()`);
  await clickAt(pageSend, spot.x, spot.y, 'right');
  await waitForExpr(pageSend, `Boolean(${el('context-generate-image')})`, 'the canvas menu with "Generate image"');
  const before = await evalExpr(pageSend, `${STORE}.temporal.getState().pastStates.length`);
  await clickAt(pageSend, ...(await evalExpr(pageSend, `(() => { const r = ${el('context-generate-image')}.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`)));
  await waitForExpr(pageSend, `Boolean(${el('generate-image-dialog')})`, 'the generate dialog to open');
  assert(!(await evalExpr(pageSend, `Boolean(${el('canvas-context-menu')})`)), 'The menu closes');

  await evalExpr(pageSend, `(${el('generate-image-prompt')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'a lighthouse at dusk' });
  await clickAt(pageSend, ...(await evalExpr(pageSend, `(() => { const r = ${el('generate-image-submit')}.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`)));
  await waitForExpr(pageSend, `Boolean(${el('generate-image-done')})`, 'the done mark');

  const images = await evalExpr(pageSend, imagesOnPage);
  assert(images.length === 1, 'One Image was added', images);
  assert(Math.abs(images[0].x - spot.flowX) < 1 && Math.abs(images[0].y - spot.flowY) < 1, 'Its top-left corner is at the click', { images, spot });
  const after = await evalExpr(pageSend, `${STORE}.temporal.getState().pastStates.length`);
  assert(after - before === 1, 'Adding the Image is one Undo step', { before, after });
  console.log('  ✓ Right-click "Generate image" opens the dialog; the Image lands at the click in one Undo step');

  await dispatchKey(pageSend, { key: 'Escape', code: 'Escape', keyCode: 27 });
  await waitForExpr(pageSend, `!${el('generate-image-dialog')}`, 'Escape to close the dialog');
  await evalExpr(pageSend, `(${STORE}.getState().setSelectedNodes([]), window.__CREATIVE_NEURO_AI__.setImageService(null), true)`);
}
