/**
 * E2E Step 87 (#281, spec #251): what one AI reply creates on the Page without positions is laid
 * out as one block and placed in a free spot of the view. On a fresh Page with one object of the
 * user's in the middle of the view, a fake model (page test hook `window.__CREATIVE_NEURO_AI__`)
 * creates three Shapes linked A → B → C by Connectors, without x/y. They come out in one column
 * (the Page's default top-to-bottom Auto Layout), inside the view, clear of the user's object,
 * which does not move; one Undo removes the whole block.
 */
import path from 'node:path';
import fs from 'node:fs';
import { dispatchKey, evalExpr, waitForExpr, sleep } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const store = 'window.__CREATIVE_NEURO_STORE__.getState()';
const LABELS = ['Idea (#281)', 'Plan (#281)', 'Ship (#281)'];

const fakeModel = `{
  calls: 0,
  async generate() {
    this.calls += 1;
    if (this.calls === 1) {
      return { toolCalls: [
        { name: 'create_shape', args: { text: ${JSON.stringify(LABELS[0])}, ref: 'a' } },
        { name: 'create_shape', args: { text: ${JSON.stringify(LABELS[1])}, ref: 'b' } },
        { name: 'create_shape', args: { text: ${JSON.stringify(LABELS[2])}, ref: 'c' } },
        { name: 'create_connector', args: { sourceId: 'a', targetId: 'b' } },
        { name: 'create_connector', args: { sourceId: 'b', targetId: 'c' } },
      ] };
    }
    return { text: 'Drew the three steps.', toolCalls: [] };
  },
}`;

/** The visible part of the Page in Page coordinates, read from the rendered React Flow canvas. */
const visibleArea = `(() => {
  const pane = document.querySelector('.react-flow');
  const rect = pane.getBoundingClientRect();
  const m = /translate\\(([-\\d.]+)px,\\s*([-\\d.]+)px\\)\\s*scale\\(([-\\d.]+)\\)/.exec(pane.querySelector('.react-flow__viewport')?.style.transform || '');
  const [tx, ty, zoom] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 1];
  return { x: -tx / zoom, y: -ty / zoom, width: rect.width / zoom, height: rect.height / zoom };
})()`;

const pageBoxes = `(() => {
  const s = ${store};
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]).filter(Boolean).map((n) => ({
    id: n.id, label: n.data?.label, x: n.position.x, y: n.position.y, width: n.width, height: n.height,
  }));
})()`;

const overlap = (a, b) => !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);

export async function runStep87AiBlockPlacement(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 87] Verifying what one AI reply draws on the Page is placed as one block (#281)...');

  const previousPageId = await evalExpr(pageSend, `${store}.activePageId`);
  const pageId = await evalExpr(pageSend, `${store}.addPage('AI block placement (#281)')`);
  await sleep(300);

  await evalExpr(pageSend, `(window.__e2eFakeModel = ${fakeModel}, window.__CREATIVE_NEURO_AI__.setModel(window.__e2eFakeModel), true)`);
  if (!(await evalExpr(pageSend, `Boolean(${el('ai-chat-panel')})`))) {
    await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
    await waitForExpr(pageSend, `Boolean(${el('ai-chat-panel')})`, 'the AI chat panel to open');
  }
  await sleep(300);

  // The user's own object, in the middle of what they see.
  const area = await evalExpr(pageSend, visibleArea);
  const mine = { x: Math.round(area.x + area.width / 2 - 100), y: Math.round(area.y + area.height / 2 - 50), width: 200, height: 100 };
  await evalExpr(pageSend, `(${store}.addNode({ id: 'e2e-281-mine', type: 'shape', position: { x: ${mine.x}, y: ${mine.y} }, width: 200, height: 100, data: { label: 'Mine (#281)' } }), true)`);
  await sleep(200);
  const undoDepth = await evalExpr(pageSend, `window.__CREATIVE_NEURO_STORE__.temporal.getState().pastStates.length`);

  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'draw idea, plan, ship as linked steps' });
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  await waitForExpr(pageSend, `window.__e2eFakeModel.calls >= 2 && !${el('ai-chat-panel')}?.querySelector('[data-testid="ai-chat-stop-btn"]')`, 'the AI response to finish', 10000);

  const boxes = await evalExpr(pageSend, pageBoxes);
  const steps = LABELS.map((label) => boxes.find((b) => b.label === label));
  const after = boxes.find((b) => b.id === 'e2e-281-mine');
  assert(steps.every(Boolean), 'The three new Shapes are on the Page', boxes);
  const edgeCount = await evalExpr(pageSend, `(() => { const s = ${store}; return s.pages[s.activePageId].edgeIds.length; })()`);
  assert(edgeCount === 2, 'The two new Connectors are on the Page', edgeCount);
  assert(after.x === mine.x && after.y === mine.y, "The user's object did not move", { mine, after });

  const view = await evalExpr(pageSend, visibleArea);
  const inside = (b) => b.x >= view.x && b.y >= view.y && b.x + b.width <= view.x + view.width && b.y + b.height <= view.y + view.height;
  assert(steps.every(inside), 'The block lies inside the view', { view, steps });
  assert(steps.every((b) => !overlap(b, after)), "The block is clear of the user's object", { steps, mine: after });
  const [a, b, c] = steps;
  assert(a.x === b.x && b.x === c.x && a.y + a.height <= b.y && b.y + b.height <= c.y,
    'The block is laid out top to bottom in one column, in link order', steps);
  console.log("  ✓ The three linked Shapes are laid out in one column, inside the view, clear of the user's object");

  if (screenshotsDir) {
    await sleep(250);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '87_ai_block_placement.png'), Buffer.from(shot.result.data, 'base64'));
  }

  // One Undo step: one Undo removes the whole block and nothing else.
  const depth = await evalExpr(pageSend, `window.__CREATIVE_NEURO_STORE__.temporal.getState().pastStates.length`);
  assert(depth === undoDepth + 1, 'The reply is one Undo step', { before: undoDepth, after: depth });
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_STORE__.temporal.getState().undo(), true)`);
  await sleep(200);
  const undone = await evalExpr(pageSend, pageBoxes);
  assert(undone.length === 1 && undone[0].id === 'e2e-281-mine' && undone[0].x === mine.x && undone[0].y === mine.y,
    "One Undo removes the whole block and leaves the user's object", undone);
  console.log('  ✓ One Undo removes the whole block');

  // Clean up: back to the earlier Page, drop the test Page, close the panel, drop the fake model.
  await evalExpr(pageSend, `(() => { const s = ${store}; s.setActivePage(${JSON.stringify(previousPageId)}); s.deletePage(${JSON.stringify(pageId)}); return true; })()`);
  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
  await waitForExpr(pageSend, `!${el('ai-chat-panel')}`, 'the AI chat panel to close');
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setModel(null), delete window.__e2eFakeModel, true)`);
}
