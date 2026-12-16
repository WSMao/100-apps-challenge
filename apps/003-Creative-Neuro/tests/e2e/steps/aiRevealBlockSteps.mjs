/**
 * E2E Step 88 (#278 / #281 review fixes, spec #251): when the AI's block has to go beside a full
 * view, the view scrolls so the whole block is visible, not just its last object. On a fresh Page
 * whose view is covered by one big object of the user's, a fake model (page test hook
 * `window.__CREATIVE_NEURO_AI__`) creates four Shapes linked A → B → C → D without x/y. After the
 * response every one of them lies inside the view, at the same zoom. The view is put back after.
 */
import path from 'node:path';
import fs from 'node:fs';
import { dispatchKey, evalExpr, waitForExpr, sleep } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const store = 'window.__CREATIVE_NEURO_STORE__.getState()';
const LABELS = ['One (#251 reveal)', 'Two (#251 reveal)', 'Three (#251 reveal)', 'Four (#251 reveal)'];

const fakeModel = `{
  calls: 0,
  async generate() {
    this.calls += 1;
    if (this.calls === 1) {
      const labels = ${JSON.stringify(LABELS)};
      return { toolCalls: [
        ...labels.map((text, i) => ({ name: 'create_shape', args: { text, ref: 's' + i } })),
        ...labels.slice(1).map((_, i) => ({ name: 'create_connector', args: { sourceId: 's' + i, targetId: 's' + (i + 1) } })),
      ] };
    }
    return { text: 'Drew the four steps.', toolCalls: [] };
  },
}`;

/** React Flow's viewport and the canvas size, read from the rendered canvas. */
const reading = `(() => {
  const pane = document.querySelector('.react-flow');
  const rect = pane.getBoundingClientRect();
  const m = /translate\\(([-\\d.]+)px,\\s*([-\\d.]+)px\\)\\s*scale\\(([-\\d.]+)\\)/.exec(pane.querySelector('.react-flow__viewport')?.style.transform || '');
  const [x, y, zoom] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 1];
  return { x, y, zoom, width: rect.width, height: rect.height };
})()`;

const areaOf = (r) => ({ x: -r.x / r.zoom, y: -r.y / r.zoom, width: r.width / r.zoom, height: r.height / r.zoom });

const pageBoxes = `(() => {
  const s = ${store};
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]).filter(Boolean).map((n) => ({
    id: n.id, label: n.data?.label, x: n.position.x, y: n.position.y, width: n.width, height: n.height,
  }));
})()`;

const reveal = (ids) => `(window.dispatchEvent(new CustomEvent('creative-neuro:ensure-node-visible', { detail: { nodeIds: ${JSON.stringify(ids)} } })), true)`;

export async function runStep88AiRevealBlock(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 88] Verifying the view scrolls to the whole block the AI placed beside a full view (#251)...');

  const previousPageId = await evalExpr(pageSend, `${store}.activePageId`);
  const pageId = await evalExpr(pageSend, `${store}.addPage('AI reveal block (#251)')`);
  await sleep(300);

  await evalExpr(pageSend, `(window.__e2eFakeModel = ${fakeModel}, window.__CREATIVE_NEURO_AI__.setModel(window.__e2eFakeModel), true)`);
  if (!(await evalExpr(pageSend, `Boolean(${el('ai-chat-panel')})`))) {
    await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
    await waitForExpr(pageSend, `Boolean(${el('ai-chat-panel')})`, 'the AI chat panel to open');
  }
  await sleep(300);

  // The user's object covers the whole view: the block can only go beside it.
  const original = await evalExpr(pageSend, reading);
  const area = areaOf(original);
  await evalExpr(pageSend, `(${store}.addNode({ id: 'e2e-251-wall', type: 'shape', position: { x: ${Math.floor(area.x)}, y: ${Math.floor(area.y)} }, width: ${Math.ceil(area.width) + 2}, height: ${Math.ceil(area.height) + 2}, data: { label: 'Wall (#251)' } }), true)`);
  await sleep(200);

  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'draw four linked steps' });
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  await waitForExpr(pageSend, `window.__e2eFakeModel.calls >= 2 && !${el('ai-chat-panel')}?.querySelector('[data-testid="ai-chat-stop-btn"]')`, 'the AI response to finish', 10000);
  await sleep(600); // the scroll animates

  const boxes = await evalExpr(pageSend, pageBoxes);
  const steps = LABELS.map((label) => boxes.find((b) => b.label === label));
  assert(steps.every(Boolean), 'The four new Shapes are on the Page', boxes);
  const after = await evalExpr(pageSend, reading);
  assert(after.zoom === original.zoom, 'The zoom is kept', { original, after });
  const view = areaOf(after);
  const inside = (b) => b.x >= view.x && b.y >= view.y && b.x + b.width <= view.x + view.width && b.y + b.height <= view.y + view.height;
  assert(after.x !== original.x || after.y !== original.y, 'The view scrolled to the block', { original, after });
  assert(steps.every(inside), 'Every object of the block is in view, not just the last one', { view, steps });
  console.log('  ✓ The view scrolled (same zoom) so all four new Shapes are visible');

  if (screenshotsDir) {
    await sleep(250);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '88_ai_reveal_block.png'), Buffer.from(shot.result.data, 'base64'));
  }

  // Clean up. Put the view back (all Pages share it): revealing a box bigger than the view shows
  // its top-left corner at the 60 px margin, so a box starting there scrolls back exactly.
  const anchor = { x: (60 - original.x) / original.zoom, y: (60 - original.y) / original.zoom };
  await evalExpr(pageSend, `(() => { const s = ${store}; s.setSelectedNodes([]); s.deleteNodes([...s.pages[s.activePageId].nodeIds]); return true; })()`);
  await evalExpr(pageSend, `(${store}.addNode({ id: 'e2e-251-anchor', type: 'shape', position: ${JSON.stringify(anchor)}, width: ${Math.ceil(area.width) * 2}, height: ${Math.ceil(area.height) * 2}, data: { label: '' } }), true)`);
  await evalExpr(pageSend, reveal(['e2e-251-anchor']));
  await sleep(600);
  const restored = await evalExpr(pageSend, reading);
  assert(Math.abs(restored.x - original.x) < 0.5 && Math.abs(restored.y - original.y) < 0.5, 'The view is put back where it was', { original, restored });
  await evalExpr(pageSend, `(() => { const s = ${store}; s.setActivePage(${JSON.stringify(previousPageId)}); s.deletePage(${JSON.stringify(pageId)}); return true; })()`);
  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
  await waitForExpr(pageSend, `!${el('ai-chat-panel')}`, 'the AI chat panel to close');
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setModel(null), delete window.__e2eFakeModel, true)`);
}
