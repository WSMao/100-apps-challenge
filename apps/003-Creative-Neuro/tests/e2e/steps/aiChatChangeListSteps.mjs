/**
 * E2E Step 77 (#269, spec #249): under an AI response the panel lists what it changed. A fake
 * model (page test hook `window.__CREATIVE_NEURO_AI__`) creates a rectangle and then tries to
 * change a locked one: the created rectangle is listed and clicking it selects it; the Lock
 * refusal names the locked object and that object is unchanged.
 */
import path from 'node:path';
import fs from 'node:fs';
import { dispatchKey, evalExpr, waitForExpr, sleep } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
/** Inside the newest AI message (earlier steps may have left messages in the panel). */
const inLast = (testId) => `[...document.querySelectorAll('[data-testid="ai-chat-message-assistant"]')].at(-1)?.querySelector('[data-testid="${testId}"]')`;
const store = 'window.__CREATIVE_NEURO_STORE__.getState()';
const CREATED = 'Made by AI (#269)';
const LOCKED = 'Locked by user (#269)';

/** Step 1: create a rectangle. Step 2: try to rename the locked one (refused). Step 3: final text. */
const fakeModel = (lockedId) => `{
  calls: 0,
  async generate() {
    this.calls += 1;
    if (this.calls === 1) return { toolCalls: [{ name: 'create_shape', args: { shape: 'rectangle', text: ${JSON.stringify(CREATED)}, x: 120, y: 120 } }] };
    if (this.calls === 2) return { toolCalls: [{ name: 'update_object', args: { id: ${JSON.stringify(lockedId)}, text: 'renamed' } }] };
    return { text: 'Added one rectangle; the other one is locked.', toolCalls: [] };
  },
}`;

export async function runStep77AiChatChangeList(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 77] Verifying the AI chat change list and Lock refusal (#269)...');

  // A locked object the user made.
  const lockedId = await evalExpr(pageSend, `(() => {
    const id = ${store}.addNode({ type: 'shape', position: { x: 120, y: 360 }, data: { label: ${JSON.stringify(LOCKED)}, shapeType: 'rectangle' } });
    ${store}.setNodeLocked(id, true);
    return id;
  })()`);
  assert(typeof lockedId === 'string', 'A locked object to refuse', lockedId);

  await evalExpr(pageSend, `(window.__e2eFakeModel = ${fakeModel(lockedId)}, window.__CREATIVE_NEURO_AI__.setModel(window.__e2eFakeModel), true)`);
  if (!(await evalExpr(pageSend, `Boolean(${el('ai-chat-panel')})`))) {
    await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
    await waitForExpr(pageSend, `Boolean(${el('ai-chat-panel')})`, 'the AI chat panel to open');
  }

  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'add a rectangle and rename the locked one' });
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  await waitForExpr(pageSend, `Boolean(${inLast('ai-chat-changes-created')}) && Boolean(${inLast('ai-chat-lock-refusal')})`, 'the change list and the Lock refusal');

  const createdId = await evalExpr(pageSend, `(() => {
    const s = ${store};
    return s.pages[s.activePageId].nodeIds.find((id) => s.nodes[id]?.data?.label === ${JSON.stringify(CREATED)});
  })()`);
  assert(createdId, 'The AI-created rectangle is on the current Page');
  const shown = await evalExpr(pageSend, `({
    items: [...${inLast('ai-chat-changes-created')}.querySelectorAll('[data-testid="ai-chat-change-item"]')].map((n) => ({ id: n.dataset.objectId, text: n.textContent, tag: n.tagName })),
    lock: ${inLast('ai-chat-lock-refusal')}.textContent,
    lockedLabel: ${store}.nodes[${JSON.stringify(lockedId)}].data.label,
  })`);
  assert(shown.items.length === 1 && shown.items[0].id === createdId && shown.items[0].text.includes(CREATED) && shown.items[0].tag === 'BUTTON',
    'The change list shows the created rectangle as a clickable item', shown);
  assert(shown.lock.includes(LOCKED), 'The Lock refusal names the locked object', shown);
  assert(shown.lockedLabel === LOCKED, 'The locked object is unchanged', shown);
  console.log('  ✓ The change list shows the AI-created rectangle; the Lock refusal names the locked object');

  await evalExpr(pageSend, `(${store}.setSelectedNodes([]), true)`);
  await evalExpr(pageSend, `(${inLast('ai-chat-changes-created')}.querySelector('[data-testid="ai-chat-change-item"]').click(), true)`);
  await waitForExpr(pageSend, `JSON.stringify(${store}.selectedNodeIds) === ${JSON.stringify(JSON.stringify([createdId]))}`, 'a click on the list item to select the rectangle');
  console.log('  ✓ Clicking the item selects the rectangle on the canvas');

  if (screenshotsDir) {
    await sleep(250);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '77_ai_chat_change_list.png'), Buffer.from(shot.result.data, 'base64'));
  }

  // Clean up: remove both objects, close the panel, drop the fake model.
  await evalExpr(pageSend, `(() => {
    const s = ${store};
    s.setNodeLocked(${JSON.stringify(lockedId)}, false);
    s.deleteNodes([${JSON.stringify(lockedId)}, ${JSON.stringify(createdId)}]);
    return true;
  })()`);
  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
  await waitForExpr(pageSend, `!${el('ai-chat-panel')}`, 'the AI chat panel to close');
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setModel(null), delete window.__e2eFakeModel, true)`);
}
