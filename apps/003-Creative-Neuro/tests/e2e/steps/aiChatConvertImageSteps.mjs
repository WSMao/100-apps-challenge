/**
 * E2E Step 103 (#311, spec #253): converting an Image to a Diagram in the AI chat. A fake chat model first asks for
 * `generate_image`, then for `convert_image_to_graphic` (target "diagram"); a fake image service makes the Image and a
 * fake recognizer (page test hook `setRecognizer`) answers a 2-step flowchart. The batch replaces the Image by a Diagram
 * (as ONE Undo step) and nothing is left in the Image's conversion state. A second ask, where the recognizer fails
 * ("not a flowchart"), changes nothing and the model is told the error. Console errors fail the run.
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
const REPLY_GENERATED = 'Here is your flowchart picture.';
const REPLY_CONVERTED = 'The picture is now a diagram.';
const REPLY_REFUSED = 'The picture could not be converted.';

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


/** generate -> generate_image; "convert" -> convert_image_to_graphic on the first Image of the Page; then a reply by the tool's answer. */
const fakeModel = `{
  async generate(request) {
    const last = request.conversation.at(-1);
    if (last.role === 'tool') {
      const r = last.results[0];
      if (r.name === 'generate_image') return { text: ${JSON.stringify(REPLY_GENERATED)}, toolCalls: [] };
      window.__e2eToolAnswer = r.response;
      return { text: r.response.status === 'ok' ? ${JSON.stringify(REPLY_CONVERTED)} : ${JSON.stringify(REPLY_REFUSED)}, toolCalls: [] };
    }
    if (last.text.includes('generate')) return { toolCalls: [{ name: 'generate_image', args: { prompt: 'a flowchart' } }] };
    const image = request.canvas.objects.find((o) => o.type === 'image');
    return { toolCalls: [{ name: 'convert_image_to_graphic', args: { id: image.id, target: 'diagram' } }] };
  },
}`;

const fakeService = (png) => `{
  async generate() { return { mimeType: 'image/png', base64: ${JSON.stringify(png)} }; },
  async edit() { throw new Error('not used'); },
}`;

const fakeRecognizer = `{
  requests: [],
  fail: false,
  async recognize(request) {
    this.requests.push({ target: request.target, mimeType: request.image.mimeType });
    if (this.fail) { const e = new Error('not a flowchart'); e.name = 'NotADiagramError'; throw e; }
    return { kind: 'diagram', direction: 'TB', nodes: [{ id: 'a', text: 'Start', shape: 'rounded' }, { id: 'b', text: 'Finish', shape: 'rectangle' }], edges: [{ from: 'a', to: 'b', directed: true }], groups: [] };
  },
}`;

const pageTypes = `(() => {
  const s = ${STORE}.getState();
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]?.type);
})()`;
const undoCount = `${STORE}.temporal.getState().pastStates.length`;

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

export async function runStep103AiChatConvertImage(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 103] Verifying Image to Diagram in the AI chat with a fake model and recognizer (#311)...');
  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI chat convert image E2E'));
    s.setSelectedNodes([]);
    return true;
  })()`);
  await sleep(200);
  await evalExpr(pageSend, `(window.__e2eFakeModel = ${fakeModel}, window.__CREATIVE_NEURO_AI__.setModel(window.__e2eFakeModel), true)`);
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setImageService(${fakeService(solidPngBase64(192, 108))}), true)`);
  await evalExpr(pageSend, `(window.__e2eRecognizer = ${fakeRecognizer}, window.__CREATIVE_NEURO_AI__.setRecognizer(window.__e2eRecognizer), true)`);
  if (!(await evalExpr(pageSend, panelOpen))) await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
  await waitForExpr(pageSend, panelOpen, 'the AI chat panel to open');

  await ask(pageSend, 'generate a flowchart picture', REPLY_GENERATED);
  const imageId = await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); return s.pages[s.activePageId].nodeIds.find((id) => s.nodes[id]?.type === 'image'); })()`);
  assert(imageId, 'A generated Image is on the Page');

  // A failing recognition first: nothing changes.
  await evalExpr(pageSend, '(window.__e2eRecognizer.fail = true, true)');
  // Earlier steps fill the 100-step Undo limit, where the count stops growing; start from an empty history.
  await evalExpr(pageSend, `(${STORE}.temporal.getState().clear(), true)`);
  const before = await evalExpr(pageSend, undoCount);
  await ask(pageSend, 'convert the picture to a diagram', REPLY_REFUSED);
  assert(JSON.stringify(await evalExpr(pageSend, pageTypes)) === '["image"]', 'A failed conversion leaves the Image', await evalExpr(pageSend, pageTypes));
  assert((await evalExpr(pageSend, undoCount)) === before, 'A failed conversion adds no Undo step');
  const refusal = await evalExpr(pageSend, 'window.__e2eToolAnswer');
  assert(refusal.status === 'error' && /converting|picture/i.test(refusal.error), 'The model is told why', refusal);
  console.log('  \u2713 A recognition failure changes nothing and the AI hears why');

  await evalExpr(pageSend, '(window.__e2eRecognizer.fail = false, true)');
  await ask(pageSend, 'convert the picture to a diagram again', REPLY_CONVERTED);
  const types = await evalExpr(pageSend, pageTypes);
  assert(JSON.stringify(types) === '["diagram"]', 'The Image is replaced by a Diagram', types);
  assert((await evalExpr(pageSend, undoCount)) === before + 1, 'The conversion is one Undo step');
  const asked = await evalExpr(pageSend, 'window.__e2eRecognizer.requests');
  assert(asked.length === 2 && asked.every((r) => r.target === 'diagram' && r.mimeType === 'image/png'), 'The recognizer got the picture and the target', asked);
  const labels = await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); const d = s.pages[s.activePageId].nodeIds.map((i) => s.nodes[i]).find((n) => n?.type === 'diagram'); return (d?.data?.diagram?.nodes ?? []).map((n) => n.data?.label).sort(); })()`);
  assert(JSON.stringify(labels) === '["Finish","Start"]', 'The Diagram has the recognized steps', labels);
  if (screenshotsDir) {
    await sleep(300);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '103_ai_chat_convert_image.png'), Buffer.from(shot.result.data, 'base64'));
  }
  console.log('  \u2713 The chat conversion replaced the Image by a Diagram as one Undo step');

  await evalExpr(pageSend, `(() => {
    window.__CREATIVE_NEURO_AI__.setModel(null);
    window.__CREATIVE_NEURO_AI__.setImageService(null);
    window.__CREATIVE_NEURO_AI__.setRecognizer(null);
    delete window.__e2eFakeModel; delete window.__e2eRecognizer; delete window.__e2eToolAnswer;
    return true;
  })()`);
  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
  await waitForExpr(pageSend, `!${panelOpen}`, 'the panel to close');
}
