/**
 * E2E Step 92 (#287, spec #252): generating an image in the AI chat. A fake chat model asks for
 * `generate_image`, a fake image service (page test hook) returns a real 192×108 PNG. The Image appears
 * on the Page showing the picture and remembering its settings; ⌘Z removes it as one step. A second
 * request whose image service fails adds nothing.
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
const PROMPT = 'a lighthouse at dusk';
const REPLY = 'Here is your lighthouse.';
const FAIL_REPLY = 'The image could not be made.';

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

/** First call → generate_image; after the tool result → text depending on whether it worked. */
const fakeModel = `{
  async generate(request) {
    const last = request.conversation.at(-1);
    if (last.role === 'tool') {
      const ok = last.results[0].response.status === 'ok';
      return { text: ok ? ${JSON.stringify(REPLY)} : ${JSON.stringify(FAIL_REPLY)}, toolCalls: [] };
    }
    return { toolCalls: [{ name: 'generate_image', args: { prompt: ${JSON.stringify(PROMPT)}, aspectRatio: '16:9', style: 'photo' } }] };
  },
}`;

const fakeService = (base64, fail) => `{
  calls: [],
  async generate(request) {
    this.calls.push(request);
    if (${fail}) throw new Error('boom');
    return { mimeType: 'image/png', base64: ${JSON.stringify(base64)} };
  },
  async edit() { throw new Error('not used'); },
}`;

const imagesOnPage = `(() => {
  const s = ${STORE}.getState();
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]).filter((n) => n?.type === 'image')
    .map((n) => ({ id: n.id, width: n.width, height: n.height, data: n.data }));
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

export async function runStep92AiChatGenerateImage(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 92] Verifying image generation in the AI chat with a fake model and image service (#287)...');
  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI chat image E2E'));
    s.setSelectedNodes([]);
    return true;
  })()`);
  await sleep(200);
  await evalExpr(pageSend, `(window.__e2eFakeModel = ${fakeModel}, window.__CREATIVE_NEURO_AI__.setModel(window.__e2eFakeModel), true)`);
  await evalExpr(pageSend, `(window.__e2eFakeImage = ${fakeService(solidPngBase64(192, 108), false)}, window.__CREATIVE_NEURO_AI__.setImageService(window.__e2eFakeImage), true)`);
  if (!(await evalExpr(pageSend, panelOpen))) await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
  await waitForExpr(pageSend, panelOpen, 'the AI chat panel to open');

  await ask(pageSend, 'generate a lighthouse picture', REPLY);
  const images = await evalExpr(pageSend, imagesOnPage);
  assert(images.length === 1, 'One Image is on the Page', images);
  const [image] = images;
  assert(image.data.naturalWidth === 192 && image.data.naturalHeight === 108, 'The Image shows the generated picture', image);
  assert(image.data.aiImage?.prompt === PROMPT && image.data.aiImage.aspectRatio === '16:9' && image.data.aiImage.style === 'photo', 'The Image remembers its settings', image.data.aiImage);
  const asked = await evalExpr(pageSend, 'window.__e2eFakeImage.calls');
  assert(asked.length === 1 && asked[0].prompt === PROMPT, 'The image service was asked once with the description', asked);
  await waitForExpr(
    pageSend,
    `(() => { const img = document.querySelector('.react-flow__node[data-id="${image.id}"] img'); return Boolean(img && img.complete && img.naturalWidth === 192); })()`,
    'the generated image to show on the canvas',
  );
  if (screenshotsDir) {
    await sleep(300);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '92_ai_chat_generate_image.png'), Buffer.from(shot.result.data, 'base64'));
  }
  console.log('  ✓ The chat generated an Image on the Page with its settings');

  const undoState = await evalExpr(pageSend, `[...document.querySelectorAll('[data-testid="ai-chat-undo-response"]')].at(-1)?.dataset.state`);
  assert(undoState === 'available', 'The response can be undone', undoState);
  await evalExpr(pageSend, `([...document.querySelectorAll('[data-testid="ai-chat-undo-response-btn"]')].at(-1).click(), true)`);
  await waitForExpr(pageSend, `${imagesOnPage}.length === 0`, '"Undo this response" to remove the generated Image');
  console.log('  ✓ "Undo this response" removes it as one step');

  // A failing image service: the model is told, and the canvas stays as it was.
  await evalExpr(pageSend, `(window.__e2eFakeImage = ${fakeService('', true)}, window.__CREATIVE_NEURO_AI__.setImageService(window.__e2eFakeImage), true)`);
  await ask(pageSend, 'generate another one', FAIL_REPLY);
  assert((await evalExpr(pageSend, imagesOnPage)).length === 0, 'A failed generation adds nothing');
  console.log('  ✓ A failing image service adds nothing and the AI says so');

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
