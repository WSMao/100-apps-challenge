/**
 * E2E Step 95 (#290, spec #252): editing an Image in the AI chat. A fake chat model first asks for
 * `generate_image`, then for `edit_image` on that Image; a fake image service (page test hook) returns a 192x108
 * PNG for generate and a 108x192 one for edit. The edit leaves the Image's picture alone and attaches the result
 * as its pending new image (the overlay's Compare button shows), as one Undo step. A second edit while the new
 * image waits is refused with a tool error and nothing changes.
 */
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { dispatchKey, evalExpr, sleep, waitForExpr } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const panelOpen = `Boolean(${el('ai-chat-panel')})`;
const INSTRUCTION = 'make the sky pink';
const REPLY_GENERATED = 'Here is your picture.';
const REPLY_EDITED = 'The edit is waiting beside the picture.';
const REPLY_REFUSED = 'The edit was refused.';

/** A real, decodable `width`×`height` RGB PNG (a teal fill), as base64. */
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
  ihdr.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((1 + width * 3) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set([13, 148, 136], y * (1 + width * 3) + 1 + x * 3);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

/** generate → generate_image; "edit" → edit_image on the first Image of the Page; then a reply by the tool's answer. */
const fakeModel = `{
  async generate(request) {
    const last = request.conversation.at(-1);
    if (last.role === 'tool') {
      const response = last.results[0].response;
      if (last.results[0].name === 'generate_image') return { text: ${JSON.stringify(REPLY_GENERATED)}, toolCalls: [] };
      return { text: response.status === 'ok' ? ${JSON.stringify(REPLY_EDITED)} : ${JSON.stringify(REPLY_REFUSED)}, toolCalls: [] };
    }
    if (last.text.includes('generate')) return { toolCalls: [{ name: 'generate_image', args: { prompt: 'a lighthouse at dusk' } }] };
    const image = request.canvas.objects.find((o) => o.type === 'image');
    return { toolCalls: [{ name: 'edit_image', args: { id: image.id, instruction: ${JSON.stringify(INSTRUCTION)} } }] };
  },
}`;

const fakeService = (first, edited) => `{
  edits: [],
  async generate() { return { mimeType: 'image/png', base64: ${JSON.stringify(first)} }; },
  async edit(request) { this.edits.push(request); return { mimeType: 'image/png', base64: ${JSON.stringify(edited)} }; },
}`;

const imageNode = `(() => {
  const s = ${STORE}.getState();
  const n = s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]).find((n) => n?.type === 'image');
  return n && { id: n.id, data: n.data, undo: ${STORE}.temporal.getState().pastStates.length };
})()`;

async function ask(pageSend, text, reply) {
  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text });
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  await waitForExpr(
    pageSend,
    `[...document.querySelectorAll('[data-testid="ai-chat-message-assistant"]')].some((m) => m.textContent.includes(${JSON.stringify(reply)}))`,
    'the AI reply in the panel',
  );
}

export async function runStep95AiChatEditImage(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 95] Verifying image editing in the AI chat with a fake model and image service (#290)...');
  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI chat edit image E2E'));
    s.setSelectedNodes([]);
    return true;
  })()`);
  await sleep(200);
  await evalExpr(pageSend, `(window.__e2eFakeModel = ${fakeModel}, window.__CREATIVE_NEURO_AI__.setModel(window.__e2eFakeModel), true)`);
  await evalExpr(pageSend, `(window.__e2eFakeImage = ${fakeService(solidPngBase64(192, 108), solidPngBase64(108, 192))}, window.__CREATIVE_NEURO_AI__.setImageService(window.__e2eFakeImage), true)`);
  if (!(await evalExpr(pageSend, panelOpen))) await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
  await waitForExpr(pageSend, panelOpen, 'the AI chat panel to open');

  await ask(pageSend, 'generate a lighthouse picture', REPLY_GENERATED);
  const first = await evalExpr(pageSend, imageNode);
  assert(first && first.data.naturalWidth === 192 && !first.data.pendingImage, 'A generated Image is on the Page', first);

  await ask(pageSend, 'edit the picture', REPLY_EDITED);
  const edited = await evalExpr(pageSend, imageNode);
  assert(edited.data.assetId === first.data.assetId, 'The Image keeps its picture', edited.data);
  assert(edited.data.pendingImage?.naturalWidth === 108 && edited.data.pendingImage?.naturalHeight === 192, 'The edited picture is pending', edited.data.pendingImage);
  assert(edited.undo === first.undo + 1, 'The edit is one Undo step', { before: first.undo, after: edited.undo });
  const asked = await evalExpr(pageSend, 'window.__e2eFakeImage.edits.map((e) => e.instruction)');
  assert(asked.length === 1 && asked[0] === INSTRUCTION, 'The image service got the instruction', asked);
  await waitForExpr(pageSend, `Boolean(${el(`pending-image-compare-${edited.id}`)})`, 'the Compare button of the pending image');
  if (screenshotsDir) {
    await sleep(300);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '95_ai_chat_edit_image.png'), Buffer.from(shot.result.data, 'base64'));
  }
  console.log('  ✓ The chat edit left a pending new image beside the unchanged Image');

  await ask(pageSend, 'edit the picture again', REPLY_REFUSED);
  const again = await evalExpr(pageSend, imageNode);
  assert(again.data.pendingImage?.assetId === edited.data.pendingImage.assetId && again.undo === edited.undo, 'A second edit while one waits changes nothing', again);
  assert((await evalExpr(pageSend, 'window.__e2eFakeImage.edits.length')) === 1, 'The image service was not asked again');
  console.log('  ✓ A second edit while a new image waits is refused');

  await evalExpr(pageSend, `(() => {
    window.__CREATIVE_NEURO_AI__.setModel(null);
    window.__CREATIVE_NEURO_AI__.setImageService(null);
    delete window.__e2eFakeModel;
    delete window.__e2eFakeImage;
    return true;
  })()`);
  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
  await waitForExpr(pageSend, `!${panelOpen}`, 'the panel to close');
}
