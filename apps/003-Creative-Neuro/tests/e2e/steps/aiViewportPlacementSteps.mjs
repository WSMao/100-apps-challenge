/**
 * E2E Step 82 (#278, spec #251): an AI-created object without a position lands in the part of
 * the Page the user sees. On a fresh Page the view is panned far from (100, 100); a fake model
 * (page test hook `window.__CREATIVE_NEURO_AI__`) creates a Diagram and a Shape without x/y;
 * both lie wholly inside the visible area and do not overlap.
 */
import path from 'node:path';
import fs from 'node:fs';
import { dispatchKey, evalExpr, waitForExpr, sleep } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const store = 'window.__CREATIVE_NEURO_STORE__.getState()';
const DIAGRAM = 'Placed by AI (#278)';
const SHAPE = 'Box by AI (#278)';

const fakeModel = `{
  calls: 0,
  async generate() {
    this.calls += 1;
    if (this.calls === 1) {
      return { toolCalls: [
        { name: 'create_diagram', args: { title: ${JSON.stringify(DIAGRAM)} } },
        { name: 'create_shape', args: { text: ${JSON.stringify(SHAPE)} } },
      ] };
    }
    return { text: 'Added a flowchart and a box.', toolCalls: [] };
  },
}`;

/** React Flow's transform of the Page (shared by every Page: switching Pages does not restore it). */
const transform = `document.querySelector('.react-flow__viewport')?.style.transform || ''`;

const PAN_STEPS = 4;
const wheel = async (pageSend, at, deltaX, deltaY) => {
  for (let i = 0; i < PAN_STEPS; i++) {
    await pageSend('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(at.x), y: Math.round(at.y), deltaX, deltaY, modifiers: 0 });
    await sleep(120);
  }
  await sleep(400);
};

/** The visible part of the Page in Page coordinates, read from the rendered React Flow canvas. */
const visibleArea = `(() => {
  const pane = document.querySelector('.react-flow');
  const rect = pane.getBoundingClientRect();
  const m = /translate\\(([-\\d.]+)px,\\s*([-\\d.]+)px\\)\\s*scale\\(([-\\d.]+)\\)/.exec(pane.querySelector('.react-flow__viewport')?.style.transform || '');
  const [tx, ty, zoom] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 1];
  return { x: -tx / zoom, y: -ty / zoom, width: rect.width / zoom, height: rect.height / zoom };
})()`;

export async function runStep82AiViewportPlacement(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 82] Verifying AI-created objects land in the visible area (#278)...');

  const previousPageId = await evalExpr(pageSend, `${store}.activePageId`);
  const pageId = await evalExpr(pageSend, `${store}.addPage('AI placement (#278)')`);
  await sleep(300);

  await evalExpr(pageSend, `(window.__e2eFakeModel = ${fakeModel}, window.__CREATIVE_NEURO_AI__.setModel(window.__e2eFakeModel), true)`);
  if (!(await evalExpr(pageSend, `Boolean(${el('ai-chat-panel')})`))) {
    await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
    await waitForExpr(pageSend, `Boolean(${el('ai-chat-panel')})`, 'the AI chat panel to open');
  }
  await sleep(300);
  const originalTransform = await evalExpr(pageSend, transform);

  // Pan the empty Page far away from (100, 100) with the wheel, like a user scrolling.
  const center = await evalExpr(pageSend, `(() => { const r = document.querySelector('.react-flow').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(center.x), y: Math.round(center.y), button: 'none', buttons: 0 });
  await wheel(pageSend, center, 500, 400);
  const area = await evalExpr(pageSend, visibleArea);
  const fixedSpotVisible = 100 >= area.x && 100 <= area.x + area.width && 100 >= area.y && 100 <= area.y + area.height;
  assert(!fixedSpotVisible, 'The view is panned away from the old fixed spot (100, 100)', area);

  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'draw a flowchart and a box' });
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  await waitForExpr(pageSend, `window.__e2eFakeModel.calls >= 2 && !${el('ai-chat-panel')}?.querySelector('[data-testid="ai-chat-stop-btn"]')`, 'the AI response to finish', 10000);

  const boxes = await evalExpr(pageSend, `(() => {
    const s = ${store};
    return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]).filter(Boolean).map((n) => ({
      label: n.data?.label, x: n.position.x, y: n.position.y, width: n.width, height: n.height,
    }));
  })()`);
  const diagram = boxes.find((b) => b.label === DIAGRAM);
  const shape = boxes.find((b) => b.label === SHAPE);
  assert(diagram && shape, 'The Diagram and the Shape are on the Page', boxes);
  const after = await evalExpr(pageSend, visibleArea);
  const inside = (b) => b.x >= after.x && b.y >= after.y && b.x + b.width <= after.x + after.width && b.y + b.height <= after.y + after.height;
  assert(inside(diagram) && inside(shape), 'Both new objects lie inside the visible area', { area: after, diagram, shape });
  const apart = diagram.x + diagram.width <= shape.x || shape.x + shape.width <= diagram.x || diagram.y + diagram.height <= shape.y || shape.y + shape.height <= diagram.y;
  assert(apart, 'The new objects do not overlap', { diagram, shape });
  console.log('  ✓ The Diagram and the Shape land inside the visible area, apart from each other');

  if (screenshotsDir) {
    await sleep(250);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '82_ai_viewport_placement.png'), Buffer.from(shot.result.data, 'base64'));
  }

  // Clean up: pan back (later steps expect the view they left), back to the earlier Page, drop the
  // test Page, close the panel, drop the fake model.
  await evalExpr(pageSend, `(() => { const s = ${store}; s.setSelectedNodes([]); s.deleteNodes([...s.pages[s.activePageId].nodeIds]); return true; })()`);
  await sleep(200);
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(center.x), y: Math.round(center.y), button: 'none', buttons: 0 });
  await wheel(pageSend, center, -500, -400);
  const restored = await evalExpr(pageSend, transform);
  assert(restored === originalTransform, 'The view is panned back to where it was', { originalTransform, restored });
  await evalExpr(pageSend, `(() => { const s = ${store}; s.setActivePage(${JSON.stringify(previousPageId)}); s.deletePage(${JSON.stringify(pageId)}); return true; })()`);
  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
  await waitForExpr(pageSend, `!${el('ai-chat-panel')}`, 'the AI chat panel to close');
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setModel(null), delete window.__e2eFakeModel, true)`);
}
