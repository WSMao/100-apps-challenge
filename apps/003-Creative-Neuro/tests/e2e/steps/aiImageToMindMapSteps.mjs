/**
 * E2E Step 99 (#307, spec #253): Image to MindMap and Auto detect. A fake image service makes the Image; a fake
 * recognizer (page test hook `setRecognizer`) answers a mind map after the step releases it. Real clicks: the
 * "Image to graphic" submenu offers Diagram, MindMap and Auto detect; MindMap asks for "mindmap" and the preview draws
 * the central topic and branches; Cancel, then the other form (Diagram) can be chosen on the same Image and asks for
 * "diagram"; Auto detect asks for "auto" and a mind map answer is previewed as a MindMap; Confirm replaces the Image
 * by a MindMap centered on it (Mermaid in sync) as ONE Undo step; Cmd+Z brings the Image back. Console errors fail the run.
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


/** Answers a mind map (or the flowchart of `window.__e2eAnswer = 'diagram'`) once `window.__e2eRecognizeRelease()` is called. */
const FAKE_RECOGNIZER = `{
  requests: [],
  recognize(request, { signal } = {}) {
    this.requests.push({ target: request.target });
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(new DOMException('cancelled', 'AbortError'));
      if (signal?.aborted) return onAbort();
      signal?.addEventListener('abort', onAbort, { once: true });
      window.__e2eRecognizeRelease = () => resolve(window.__e2eAnswer === 'diagram'
        ? { kind: 'diagram', direction: 'TB', nodes: [{ id: 'a', text: 'A', shape: 'rectangle' }, { id: 'b', text: 'B', shape: 'rectangle' }], edges: [{ from: 'a', to: 'b', directed: true }], groups: [] }
        : {
            kind: 'mindmap',
            direction: 'LR',
            nodes: [
              { id: 'b2', text: '分支二', shape: 'other', parentId: 'r', order: 1 },
              { id: 'r', text: '中心主題', shape: 'other' },
              { id: 'b1', text: 'Branch one', shape: 'other', parentId: 'r', order: 0 },
              { id: 'c1', text: 'Leaf', shape: 'other', parentId: 'b1', order: 0 },
            ],
            edges: [],
            groups: [],
          });
    });
  },
}`;

const state = (id) => `(() => {
  const s = ${STORE}.getState();
  const n = s.nodes[${JSON.stringify(id)}];
  return { node: n && { position: n.position, width: n.width, height: n.height, type: n.type }, undo: ${STORE}.temporal.getState().pastStates.length };
})()`;

async function clickTestId(pageSend, testId) {
  const box = await evalExpr(pageSend, `(() => { const r = ${el(testId)}?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
  assert(box, `"${testId}" is on screen`);
  await clickAt(pageSend, box.x, box.y);
}

async function convertWith(pageSend, id, testId, progress = true) {
  const box = await evalExpr(pageSend, `(() => { const r = ${el(`image-node-${id}`)}?.getBoundingClientRect(); return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  assert(box, 'The Image is on screen');
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'right', clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'right', clickCount: 1 });
  await waitForExpr(pageSend, `Boolean(${el('context-convert-image')})`, 'the "Image to graphic" menu entry');
  await clickTestId(pageSend, 'context-convert-image');
  await waitForExpr(pageSend, `Boolean(${el('context-convert-image-diagram')}) && Boolean(${el('context-convert-image-mindmap')}) && Boolean(${el('context-convert-image-auto')})`, 'Diagram, MindMap and Auto detect in the submenu');
  await clickTestId(pageSend, testId);
  if (progress) await waitForExpr(pageSend, `Boolean(${el(`convert-image-progress-${id}`)})`, 'the converting spinner');
}

export async function runStep99AiImageToMindMap(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 99] Verifying Image to MindMap and Auto detect (#307)...');
  const shot = async (name) => {
    if (!screenshotsDir) return;
    const result = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, name), Buffer.from(result.result.data, 'base64'));
  };

  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI convert MindMap E2E'));
    s.setSelectedNodes([]);
    return true;
  })()`);
  await sleep(200);
  const picture = solidPngBase64(192, 108, [16, 120, 80]);
  await evalExpr(pageSend, `(window.__e2eFakeImageService = { async generate() { return { mimeType: 'image/png', base64: ${JSON.stringify(picture)} }; }, async edit() { throw new Error('unused'); } }, window.__CREATIVE_NEURO_AI__.setImageService(window.__e2eFakeImageService), window.__e2eRecognizer = ${FAKE_RECOGNIZER}, window.__e2eAnswer = 'mindmap', window.__CREATIVE_NEURO_AI__.setRecognizer(window.__e2eRecognizer), true)`);

  await clickTestId(pageSend, 'toolbar-generate-image');
  await waitForExpr(pageSend, `Boolean(${el('generate-image-dialog')})`, 'the generate dialog to open');
  await evalExpr(pageSend, `(${el('generate-image-prompt')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'a mind map' });
  await clickTestId(pageSend, 'generate-image-submit');
  await waitForExpr(pageSend, `Boolean(${el('generate-image-done')})`, 'the image to be added');
  await clickTestId(pageSend, 'generate-image-close');
  await waitForExpr(pageSend, `!${el('generate-image-dialog')}`, 'the dialog to close');
  const id = await evalExpr(pageSend, `${STORE}.getState().selectedNodeIds[0]`);
  assert(id, 'The Image is selected');
  const original = await evalExpr(pageSend, state(id));

  // 1. MindMap: the request asks for "mindmap"; the preview draws the central topic and branches.
  await convertWith(pageSend, id, 'context-convert-image-mindmap');
  await evalExpr(pageSend, `(window.__e2eRecognizeRelease(), true)`);
  await waitForExpr(pageSend, `Boolean(${el(`convert-image-preview-${id}`)})`, 'Preview after the MindMap conversion');
  await clickTestId(pageSend, `convert-image-preview-${id}`);
  await waitForExpr(pageSend, `Boolean(document.querySelector('[data-testid="convert-preview-result"] [data-testid="mindmap-focus-modal"]'))`, 'the MindMap editor in the preview (#310)');
  const drawn = await evalExpr(pageSend, `(() => { const n = Object.values(${STORE}.getState().nodes).find((x) => x.id.startsWith('convert-preview-')); const d = n.data.mindmap; return { nodes: d.nodes.length, edges: d.edges.length, text: d.nodes.slice().sort((a, b) => a.position.y - b.position.y).map((x) => x.data.label).join(' ') }; })()`);
  assert(drawn.nodes === 4 && drawn.edges === 3 && drawn.text.includes('中心主題') && drawn.text.includes('Branch one'), 'The preview draws the MindMap', drawn);
  assert(drawn.text.indexOf('Branch one') < drawn.text.indexOf('分支二'), 'Branches keep their order', drawn);
  await shot('99_mindmap_preview.png');
  await clickTestId(pageSend, 'convert-preview-cancel');
  await waitForExpr(pageSend, `!${el('convert-preview-dialog')} && !${el(`convert-image-done-${id}`)}`, 'Cancel to return to the plain Image');
  let now = await evalExpr(pageSend, state(id));
  assert(now.undo === original.undo && now.node, 'Cancel leaves the Image alone', now);
  console.log('  \u2713 MindMap asks for "mindmap"; the preview shows the central topic and ordered branches; Cancel keeps the Image');

  // 2. The wrong form can be redone: choose Diagram on the same Image.
  {
    await evalExpr(pageSend, `(window.__e2eAnswer = 'diagram', true)`);
    await convertWith(pageSend, id, 'context-convert-image-diagram');
    await evalExpr(pageSend, `(window.__e2eRecognizeRelease(), true)`);
    await waitForExpr(pageSend, `Boolean(${el(`convert-image-preview-${id}`)})`, 'Preview after the Diagram conversion');
    await clickTestId(pageSend, `convert-image-preview-${id}`);
    await waitForExpr(pageSend, `Boolean(document.querySelector('[data-testid="convert-preview-result"] [data-testid="focus-diagram-modal"]'))`, 'the Diagram preview');
    await clickTestId(pageSend, 'convert-preview-cancel');
    await waitForExpr(pageSend, `!${el('convert-preview-dialog')}`, 'Cancel');
  }
  console.log('  \u2713 After Cancel the other form can be chosen again on the same Image');

  // 3. Auto detect: asks for "auto"; a mind map answer becomes a MindMap; Confirm = one Undo step.
  await evalExpr(pageSend, `(window.__e2eAnswer = 'mindmap', true)`);
  await convertWith(pageSend, id, 'context-convert-image-auto');
  await evalExpr(pageSend, `(window.__e2eRecognizeRelease(), true)`);
  await waitForExpr(pageSend, `Boolean(${el(`convert-image-preview-${id}`)})`, 'Preview after Auto detect');
  await clickTestId(pageSend, `convert-image-preview-${id}`);
  await waitForExpr(pageSend, `Boolean(document.querySelector('[data-testid="convert-preview-result"] [data-testid="mindmap-focus-modal"]'))`, 'the MindMap preview after Auto detect');
  const targets = await evalExpr(pageSend, 'window.__e2eRecognizer.requests.map((r) => r.target)');
  assert(JSON.stringify(targets) === JSON.stringify(['mindmap', 'diagram', 'auto']), 'The three requests differ', targets);
  const before = await evalExpr(pageSend, state(id));
  await clickTestId(pageSend, 'convert-preview-confirm');
  await waitForExpr(pageSend, `!${el('convert-preview-dialog')} && !${STORE}.getState().nodes[${JSON.stringify(id)}]`, 'the Image to be replaced');
  const after = await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    const m = s.pages[s.activePageId].nodeIds.map((nid) => s.nodes[nid]).find((n) => n.type === 'mindmap');
    const d = m?.data.mindmap;
    return { undo: ${STORE}.temporal.getState().pastStates.length, m: m && { id: m.id, x: m.position.x, y: m.position.y, w: m.width, h: m.height, sync: d.mermaidSyncEnabled, code: d.mermaidCode, labels: d.nodes.map((n) => n.data.label), root: d.nodes.find((n) => n.id === d.mainRootId)?.data.label } };
  })()`);
  assert(after.m, 'A MindMap is on the Page', after);
  assert(after.undo === before.undo + 1, 'Confirm is one Undo step', { before: before.undo, after: after.undo });
  const cx = before.node.position.x + before.node.width / 2;
  const cy = before.node.position.y + before.node.height / 2;
  assert(Math.abs(after.m.x + after.m.w / 2 - cx) <= 1 && Math.abs(after.m.y + after.m.h / 2 - cy) <= 1, 'The MindMap is centered on the Image', { after: after.m, cx, cy });
  assert(after.m.root === '中心主題' && after.m.labels.length === 4 && after.m.sync === true && after.m.code.startsWith('mindmap'), 'Central topic, topics and Mermaid are right', after.m);
  await sleep(300);
  await shot('99_mindmap_confirmed.png');
  await dispatchKey(pageSend, { key: 'z', code: 'KeyZ', keyCode: 90, modifiers: 4 });
  await waitForExpr(pageSend, `Boolean(${STORE}.getState().nodes[${JSON.stringify(id)}]) && !${STORE}.getState().nodes[${JSON.stringify(after.m.id)}]`, 'Cmd+Z to bring the Image back');
  console.log('  \u2713 Auto detect asks for "auto"; a mind map answer is previewed and confirmed as a MindMap at the Image center in one Undo step; Cmd+Z brings the Image back');

  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setImageService(null), window.__CREATIVE_NEURO_AI__.setRecognizer(null), delete window.__e2eFakeImageService, delete window.__e2eRecognizer, delete window.__e2eAnswer, true)`);
}
