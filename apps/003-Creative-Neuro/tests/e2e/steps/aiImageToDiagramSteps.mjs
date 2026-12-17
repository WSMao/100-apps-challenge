/**
 * E2E Step 97 (#305, spec #253): Image to Diagram. A fake image service makes the Image; a fake recognizer (page test hook
 * `setRecognizer`) answers after the step releases it. Real clicks: right-click the Image, "Image to graphic", "Diagram";
 * see the spinner (the project does not change, other editing goes on), then "Converted" and Preview; the dialog shows the
 * original and the read-only result; Cancel returns to the plain Image. Convert again, Confirm: the Image is replaced by a
 * Diagram centered on it with Mermaid in sync, as ONE Undo step; Cmd+Z brings the Image back. Cancel on the spinner stops
 * the conversion. Console errors fail the run.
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


/** Answers with a 3-node flowchart once `window.__e2eRecognizeRelease()` is called; aborting rejects with AbortError. */
const FAKE_RECOGNIZER = `{
  requests: [],
  recognize(request, { signal } = {}) {
    this.requests.push({ target: request.target, mimeType: request.image.mimeType, size: request.image.base64.length });
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(new DOMException('cancelled', 'AbortError'));
      if (signal?.aborted) return onAbort();
      signal?.addEventListener('abort', onAbort, { once: true });
      window.__e2eRecognizeRelease = () => resolve({
        kind: 'diagram',
        direction: 'LR',
        nodes: [
          { id: 'a', text: '開始', shape: 'pill' },
          { id: 'b', text: 'Valid?', shape: 'diamond' },
          { id: 'c', text: 'Save 儲存', shape: 'rectangle' },
        ],
        edges: [
          { from: 'a', to: 'b', directed: true },
          { from: 'b', to: 'c', label: 'yes', directed: true },
        ],
        groups: [],
      });
    });
  },
}`;

const state = (id) => `(() => {
  const s = ${STORE}.getState();
  const n = s.nodes[${JSON.stringify(id)}];
  return { node: n && { position: n.position, width: n.width, height: n.height, type: n.type, data: n.data }, pageIds: s.pages[s.activePageId].nodeIds, undo: ${STORE}.temporal.getState().pastStates.length };
})()`;

async function clickTestId(pageSend, testId) {
  const box = await evalExpr(pageSend, `(() => { const r = ${el(testId)}?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
  assert(box, `"${testId}" is on screen`);
  await clickAt(pageSend, box.x, box.y);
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

export async function runStep97AiImageToDiagram(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 97] Verifying Image to Diagram: convert, preview, cancel, confirm, undo (#305)...');
  const shot = async (name) => {
    if (!screenshotsDir) return;
    const result = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, name), Buffer.from(result.result.data, 'base64'));
  };

  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI convert E2E'));
    s.setSelectedNodes([]);
    return true;
  })()`);
  await sleep(200);
  const picture = solidPngBase64(192, 108, [79, 70, 229]);
  await evalExpr(pageSend, `(window.__e2eFakeImageService = { async generate() { return { mimeType: 'image/png', base64: ${JSON.stringify(picture)} }; }, async edit() { throw new Error('unused'); } }, window.__CREATIVE_NEURO_AI__.setImageService(window.__e2eFakeImageService), window.__e2eRecognizer = ${FAKE_RECOGNIZER}, window.__CREATIVE_NEURO_AI__.setRecognizer(window.__e2eRecognizer), true)`);

  // An Image on the Page (made with the fake image service, as Step 94 does).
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
  const original = await evalExpr(pageSend, state(id));

  // 1. Right-click -> Image to graphic -> Diagram: spinner; the project does not change.
  await startConversion(pageSend, id);
  const asked = await evalExpr(pageSend, 'window.__e2eRecognizer.requests');
  assert(asked.length === 1 && asked[0].target === 'diagram' && asked[0].mimeType === 'image/png' && asked[0].size > 100, 'The recognizer gets the picture and "diagram"', asked);
  let now = await evalExpr(pageSend, state(id));
  assert(now.undo === original.undo && now.pageIds.length === original.pageIds.length, 'Converting changes nothing in the project', now);
  await shot('97_convert_progress.png');
  // Other editing goes on meanwhile.
  await evalExpr(pageSend, `(${STORE}.getState().addNode({ type: 'text', position: { x: 20, y: 20 }, data: { label: 'meanwhile' } }), true)`);
  await evalExpr(pageSend, `(window.__e2eRecognizeRelease(), true)`);
  await waitForExpr(pageSend, `Boolean(${el(`convert-image-done-${id}`)}) && Boolean(${el(`convert-image-preview-${id}`)})`, 'the converted badge and Preview');
  console.log('  \u2713 Converting shows a spinner, changes nothing, lets other editing go on, then shows "Converted"');

  // 2. Preview: original on the left, read-only result on the right; Cancel returns to the plain Image.
  const beforePreview = await evalExpr(pageSend, state(id));
  await clickTestId(pageSend, `convert-image-preview-${id}`);
  await waitForExpr(pageSend, `Boolean(${el('convert-preview-dialog')}) && Boolean(${el('convert-preview-original')})`, 'the preview dialog');
  await waitForExpr(pageSend, `Boolean(document.querySelector('[data-testid="convert-preview-result"] [data-testid="focus-diagram-modal"]'))`, 'the Diagram editor in the preview (#310)');
  const counts = await evalExpr(pageSend, `(() => { const n = Object.values(${STORE}.getState().nodes).find((x) => x.id.startsWith('convert-preview-')); const d = n?.data.diagram; return d && { nodes: d.nodes.length, edges: d.edges.length, text: d.nodes.map((x) => x.data.label).join(' ') }; })()`);
  assert(counts?.nodes === 3 && counts.edges === 2 && counts.text.includes('開始') && counts.text.includes('Save 儲存'), 'The right side edits the converted Diagram', counts);
  assert(await evalExpr(pageSend, `Boolean(${el('convert-preview-confirm')}) && Boolean(${el('convert-preview-cancel')})`), 'Confirm and Cancel are there');
  await shot('97_convert_preview.png');
  await clickTestId(pageSend, 'convert-preview-cancel');
  await waitForExpr(pageSend, `!${el('convert-preview-dialog')} && !${el(`convert-image-done-${id}`)}`, 'the dialog to close and the Image to be plain again');
  now = await evalExpr(pageSend, state(id));
  assert(now.undo === beforePreview.undo && JSON.stringify(now.node) === JSON.stringify(beforePreview.node), 'Cancel in the preview leaves the Image as it was', now);
  console.log('  \u2713 The preview shows both sides; Cancel keeps the Image as it was');

  // 3. Cancel on the spinner stops the conversion.
  await startConversion(pageSend, id);
  await clickTestId(pageSend, `convert-image-cancel-${id}`);
  await waitForExpr(pageSend, `!${el(`convert-image-progress-${id}`)}`, 'the spinner to go');
  now = await evalExpr(pageSend, state(id));
  assert(now.undo === beforePreview.undo && now.node, 'Cancelling the conversion leaves the Image alone', now);
  console.log('  \u2713 Cancel on the spinner stops the conversion');

  // 4. Confirm: one Undo step; the Diagram sits at the Image center; Mermaid in sync; Cmd+Z brings the Image back.
  await startConversion(pageSend, id);
  await evalExpr(pageSend, `(window.__e2eRecognizeRelease(), true)`);
  await waitForExpr(pageSend, `Boolean(${el(`convert-image-preview-${id}`)})`, 'Preview after the second conversion');
  await clickTestId(pageSend, `convert-image-preview-${id}`);
  await waitForExpr(pageSend, `Boolean(${el('convert-preview-confirm')})`, 'the preview dialog');
  const before = await evalExpr(pageSend, state(id));
  await clickTestId(pageSend, 'convert-preview-confirm');
  await waitForExpr(pageSend, `!${el('convert-preview-dialog')} && !${STORE}.getState().nodes[${JSON.stringify(id)}]`, 'the Image to be replaced');
  const after = await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    const d = s.pages[s.activePageId].nodeIds.map((nid) => s.nodes[nid]).find((n) => n.type === 'diagram');
    return { undo: ${STORE}.temporal.getState().pastStates.length, diagram: d && { id: d.id, x: d.position.x, y: d.position.y, w: d.width, h: d.height, sync: d.data.diagram.mermaidSyncEnabled, code: d.data.diagram.mermaidCode, labels: d.data.diagram.nodes.map((n) => n.data.label), edges: d.data.diagram.edges.length } };
  })()`);
  assert(after.diagram, 'A Diagram is on the Page', after);
  assert(after.undo === before.undo + 1, 'Confirm is one Undo step', { before: before.undo, after: after.undo });
  const cx = before.node.position.x + before.node.width / 2;
  const cy = before.node.position.y + before.node.height / 2;
  assert(Math.abs(after.diagram.x + after.diagram.w / 2 - cx) <= 1 && Math.abs(after.diagram.y + after.diagram.h / 2 - cy) <= 1, 'The Diagram is centered on the Image', { after: after.diagram, cx, cy });
  assert(after.diagram.sync === true && after.diagram.code.startsWith('flowchart LR') && after.diagram.code.includes('Save 儲存') && after.diagram.edges === 2, 'Mermaid is in sync', after.diagram);
  await sleep(300);
  await shot('97_convert_confirmed.png');
  await dispatchKey(pageSend, { key: 'z', code: 'KeyZ', keyCode: 90, modifiers: 4 });
  await waitForExpr(pageSend, `Boolean(${STORE}.getState().nodes[${JSON.stringify(id)}]) && !${STORE}.getState().nodes[${JSON.stringify(after.diagram.id)}]`, 'Cmd+Z to bring the Image back');
  console.log('  \u2713 Confirm replaces the Image by a Diagram at its center (Mermaid in sync) in one Undo step; Cmd+Z brings the Image back');

  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setImageService(null), window.__CREATIVE_NEURO_AI__.setRecognizer(null), delete window.__e2eFakeImageService, delete window.__e2eRecognizer, true)`);
}
