/**
 * E2E Step 102 (#310, spec #253): the editable conversion preview. A fake image service makes the Image and a fake
 * recognizer answers. The preview's right side is the real Diagram / MindMap focus editor on a temporary node (no Page,
 * Undo recording paused): a real title edit there does not enter the Undo history, Cancel removes the node and leaves
 * the canvas as it was, Confirm places the EDITED result centered on the Image as ONE Undo step, and Cmd+Z brings the
 * Image back. Console errors fail the run.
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



const FAKE_RECOGNIZER = `{
  requests: [],
  recognize(request, { signal } = {}) {
    this.requests.push({ target: request.target });
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(new DOMException('cancelled', 'AbortError'));
      if (signal?.aborted) return onAbort();
      signal?.addEventListener('abort', onAbort, { once: true });
      window.__e2eRecognizeRelease = () => resolve(window.__e2eAnswer === 'mindmap'
        ? { kind: 'mindmap', direction: 'LR', nodes: [{ id: 'r', text: 'Centre', shape: 'other' }, { id: 'c', text: 'Leaf', shape: 'other', parentId: 'r', order: 0 }], edges: [], groups: [] }
        : { kind: 'diagram', direction: 'TB', nodes: [{ id: 'a', text: 'A', shape: 'rectangle' }, { id: 'b', text: 'B', shape: 'rectangle' }], edges: [{ from: 'a', to: 'b', directed: true }], groups: [] });
    });
  },
}`;

const state = (id) => `(() => {
  const s = ${STORE}.getState();
  const n = s.nodes[${JSON.stringify(id)}];
  return { node: n && { position: n.position, width: n.width, height: n.height, type: n.type }, undo: ${STORE}.temporal.getState().pastStates.length, tracking: ${STORE}.temporal.getState().isTracking, pageIds: s.pages[s.activePageId].nodeIds.length, temp: Object.keys(s.nodes).filter((k) => k.startsWith('convert-preview-')) };
})()`;

async function clickTestId(pageSend, testId) {
  const box = await evalExpr(pageSend, `(() => { const r = ${el(testId)}?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
  assert(box, `"${testId}" is on screen`);
  await clickAt(pageSend, box.x, box.y);
}

async function convertWith(pageSend, id, testId) {
  const box = await evalExpr(pageSend, `(() => { const r = ${el(`image-node-${id}`)}?.getBoundingClientRect(); return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  assert(box, 'The Image is on screen');
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'right', clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'right', clickCount: 1 });
  await waitForExpr(pageSend, `Boolean(${el('context-convert-image')})`, 'the "Image to graphic" menu entry');
  await clickTestId(pageSend, 'context-convert-image');
  await waitForExpr(pageSend, `Boolean(${el(testId)})`, 'the submenu entry');
  await clickTestId(pageSend, testId);
  await waitForExpr(pageSend, `Boolean(${el(`convert-image-progress-${id}`)})`, 'the converting spinner');
  await evalExpr(pageSend, `(window.__e2eRecognizeRelease(), true)`);
  await waitForExpr(pageSend, `Boolean(${el(`convert-image-preview-${id}`)})`, 'Preview after the conversion');
  await clickTestId(pageSend, `convert-image-preview-${id}`);
  await waitForExpr(pageSend, `Boolean(${el('convert-preview-dialog')}) && Boolean(${el('convert-preview-original')})`, 'the preview dialog');
}

const EDITOR_IN_PREVIEW = (testId) => `Boolean(document.querySelector('[data-testid="convert-preview-result"] [data-testid="${testId}"]'))`;

export async function runStep102EditablePreview(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 102] Verifying the editable conversion preview (#310)...');
  const shot = async (name) => {
    if (!screenshotsDir) return;
    const result = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, name), Buffer.from(result.result.data, 'base64'));
  };

  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI editable preview E2E'));
    s.setSelectedNodes([]);
    return true;
  })()`);
  await sleep(200);
  const picture = solidPngBase64(192, 108, [90, 60, 150]);
  await evalExpr(pageSend, `(window.__e2eFakeImageService = { async generate() { return { mimeType: 'image/png', base64: ${JSON.stringify(picture)} }; }, async edit() { throw new Error('unused'); } }, window.__CREATIVE_NEURO_AI__.setImageService(window.__e2eFakeImageService), window.__e2eRecognizer = ${FAKE_RECOGNIZER}, window.__e2eAnswer = 'diagram', window.__CREATIVE_NEURO_AI__.setRecognizer(window.__e2eRecognizer), true)`);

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
  // Earlier steps filled the 100-step Undo history; start from an empty one so "one step" can be counted.
  await evalExpr(pageSend, `(${STORE}.temporal.getState().clear(), true)`);
  const original = await evalExpr(pageSend, state(id));

  // 1. The right side is the real Diagram editor on a temporary node: on no Page, Undo recording paused.
  await convertWith(pageSend, id, 'context-convert-image-diagram');
  await waitForExpr(pageSend, EDITOR_IN_PREVIEW('focus-diagram-modal'), 'the Diagram focus editor inside the preview');
  let now = await evalExpr(pageSend, state(id));
  assert(now.temp.length === 1 && now.tracking === false, 'One temporary node exists and Undo recording is paused', now);
  assert(now.pageIds === original.pageIds && now.undo === original.undo, 'The Page and the Undo history are untouched', now);
  assert(await evalExpr(pageSend, `Boolean(${el('convert-preview-original')}) && document.querySelector('[data-testid="focus-diagram-modal"]').getBoundingClientRect().left >= ${el('convert-preview-original')}.getBoundingClientRect().right - 1`), 'The original is on the left, the editor on the right');
  assert(await evalExpr(pageSend, `document.querySelectorAll('[data-testid="focus-diagram-modal"]').length === 1`), 'Only one editor is open');
  await shot('102_editable_preview.png');

  // A real title edit in the editor (typing), not a store call.
  await clickTestId(pageSend, 'focus-diagram-title-input');
  await evalExpr(pageSend, `(${el('focus-diagram-title-input')}.select(), true)`);
  await pageSend('Input.insertText', { text: 'Edited flow' });
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13 });
  await waitForExpr(pageSend, `Object.values(${STORE}.getState().nodes).some((n) => n.id.startsWith('convert-preview-') && n.data.title === 'Edited flow')`, 'the title edit to reach the temporary node');
  await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); const tid = Object.keys(s.nodes).find((k) => k.startsWith('convert-preview-')); const d = s.nodes[tid].data.diagram; s.updateDiagramInnerNode([tid], d.nodes[0].id, { data: { label: 'EDITED A' } }); return true; })()`);
  now = await evalExpr(pageSend, state(id));
  assert(now.undo === original.undo, 'Edits in the preview are not in the Undo history', now);
  console.log('  ✓ The right side is the real Diagram editor on a temporary node; a real title edit and a node edit stay out of the Undo history');

  // 2. Cancel deletes the temporary node; the canvas is exactly as before.
  await clickTestId(pageSend, 'convert-preview-cancel');
  await waitForExpr(pageSend, `!${el('convert-preview-dialog')}`, 'Cancel');
  now = await evalExpr(pageSend, state(id));
  assert(now.temp.length === 0 && now.tracking === true && now.undo === original.undo && now.pageIds === original.pageIds && now.node, 'Cancel removes the node, resumes Undo and keeps the Image', now);
  console.log('  ✓ Cancel deletes the temporary node, resumes Undo recording and leaves the Image as it was');

  // 3. A MindMap result uses the real MindMap editor too.
  await evalExpr(pageSend, `(window.__e2eAnswer = 'mindmap', true)`);
  await convertWith(pageSend, id, 'context-convert-image-mindmap');
  await waitForExpr(pageSend, EDITOR_IN_PREVIEW('mindmap-focus-modal'), 'the MindMap focus editor inside the preview');
  assert(await evalExpr(pageSend, `document.querySelectorAll('[data-testid="mindmap-focus-modal"]').length === 1`), 'Only one MindMap editor is open');
  await shot('102_editable_mindmap.png');
  await clickTestId(pageSend, 'convert-preview-close');
  await waitForExpr(pageSend, `!${el('convert-preview-dialog')}`, 'Close');
  now = await evalExpr(pageSend, state(id));
  assert(now.temp.length === 0 && now.tracking === true && now.node, 'Close also removes the node', now);
  await clickTestId(pageSend, `convert-image-preview-${id}`);
  await waitForExpr(pageSend, EDITOR_IN_PREVIEW('mindmap-focus-modal'), 'the MindMap editor again after Close');
  await clickTestId(pageSend, 'convert-preview-cancel');
  await waitForExpr(pageSend, `!${el('convert-preview-dialog')}`, 'Cancel');
  console.log('  ✓ A MindMap result is edited in the real MindMap editor; Close removes the temporary node too');

  // 4. Confirm: the edited Diagram replaces the Image, centered, in ONE Undo step; Cmd+Z brings the Image back.
  await evalExpr(pageSend, `(window.__e2eAnswer = 'diagram', true)`);
  await convertWith(pageSend, id, 'context-convert-image-diagram');
  await waitForExpr(pageSend, EDITOR_IN_PREVIEW('focus-diagram-modal'), 'the Diagram editor again');
  await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); const tid = Object.keys(s.nodes).find((k) => k.startsWith('convert-preview-')); const d = s.nodes[tid].data.diagram; s.updateDiagramInnerNode([tid], d.nodes[0].id, { data: { label: 'EDITED A' } }); s.updateNodeData(tid, { title: 'Edited flow', label: 'Edited flow' }); return true; })()`);
  const before = await evalExpr(pageSend, state(id));
  await clickTestId(pageSend, 'convert-preview-confirm');
  await waitForExpr(pageSend, `!${el('convert-preview-dialog')} && !${STORE}.getState().nodes[${JSON.stringify(id)}]`, 'the Image to be replaced');
  const after = await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    const d = s.pages[s.activePageId].nodeIds.map((nid) => s.nodes[nid]).find((n) => n.type === 'diagram');
    return { undo: ${STORE}.temporal.getState().pastStates.length, tracking: ${STORE}.temporal.getState().isTracking, temp: Object.keys(s.nodes).filter((k) => k.startsWith('convert-preview-')), d: d && { id: d.id, x: d.position.x, y: d.position.y, w: d.width, h: d.height, title: d.data.title, labels: d.data.diagram.nodes.map((n) => n.data.label) } };
  })()`);
  assert(after.d && after.temp.length === 0 && after.tracking === true, 'The edited Diagram is on the Page and nothing temporary is left', after);
  assert(after.undo === before.undo + 1, 'Confirm is one Undo step', { before: before.undo, after: after.undo });
  assert(after.d.labels.includes('EDITED A') && after.d.title === 'Edited flow', 'The edits are in the placed Diagram', after.d);
  const cx = original.node.position.x + original.node.width / 2;
  const cy = original.node.position.y + original.node.height / 2;
  assert(Math.abs(after.d.x + after.d.w / 2 - cx) <= 1 && Math.abs(after.d.y + after.d.h / 2 - cy) <= 1, 'The Diagram is centered on the Image', { after: after.d, cx, cy });
  await sleep(300);
  await shot('102_editable_confirmed.png');
  await dispatchKey(pageSend, { key: 'z', code: 'KeyZ', keyCode: 90, modifiers: 4 });
  await waitForExpr(pageSend, `Boolean(${STORE}.getState().nodes[${JSON.stringify(id)}]) && !${STORE}.getState().nodes[${JSON.stringify(after.d.id)}]`, 'Cmd+Z to bring the Image back');
  console.log('  ✓ Confirm places the edited Diagram centered on the Image in one Undo step; one Cmd+Z brings the Image back');

  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setImageService(null), window.__CREATIVE_NEURO_AI__.setRecognizer(null), delete window.__e2eFakeImageService, delete window.__e2eRecognizer, delete window.__e2eAnswer, true)`);
}
