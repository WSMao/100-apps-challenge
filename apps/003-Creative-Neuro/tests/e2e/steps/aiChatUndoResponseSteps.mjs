/**
 * E2E Step 79 (#270, spec #249): "Undo this response". A fake model (page test hook
 * `window.__CREATIVE_NEURO_AI__`) answers each message with two tool batches. One click on
 * "Undo this response" removes both AI-created objects; after a later user change the button of
 * the next response is disabled with its reason shown.
 */
import path from 'node:path';
import fs from 'node:fs';
import { evalExpr, waitForExpr, sleep } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const panelOpen = `Boolean(${el('ai-chat-panel')})`;
const PREFIX = 'Undo E2E ';

/** Per message: batch 1 → one rectangle, batch 2 → another, then the final text. */
const fakeModel = `{
  async generate(request) {
    const conversation = request.conversation;
    const userIndex = conversation.map((e) => e.role).lastIndexOf('user');
    const user = conversation[userIndex].text;
    const steps = conversation.length - 1 - userIndex;
    const shape = (n) => ({ toolCalls: [{ name: 'create_shape', args: { shape: 'rectangle', text: ${JSON.stringify(PREFIX)} + user + ' ' + n } }] });
    if (steps === 0) return shape(1);
    if (steps === 2) return shape(2);
    return { text: 'Added two rectangles for ' + user + '.', toolCalls: [] };
  },
}`;

const aiLabels = `(() => {
  const s = window.__CREATIVE_NEURO_STORE__.getState();
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]?.data?.label).filter((l) => typeof l === 'string' && l.startsWith(${JSON.stringify(PREFIX)}));
})()`;
const undoBlocks = `[...document.querySelectorAll('[data-testid="ai-chat-undo-response"]')]`;

async function send(pageSend, text) {
  const before = await evalExpr(pageSend, `document.querySelectorAll('[data-testid="ai-chat-message-assistant"]').length`);
  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text });
  await evalExpr(pageSend, `(${el('ai-chat-send-btn')}.click(), true)`);
  await waitForExpr(
    pageSend,
    `[...document.querySelectorAll('[data-testid="ai-chat-message-assistant"]')].slice(${before}).some((m) => m.textContent.includes('Added two rectangles for ${text}.'))`,
    `the AI reply to "${text}"`,
  );
}

export async function runStep79AiUndoResponse(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 79] Verifying "Undo this response" in the AI chat (#270)...');
  await evalExpr(pageSend, `(window.__e2eFakeModel = ${fakeModel}, window.__CREATIVE_NEURO_AI__.setModel(window.__e2eFakeModel), true)`);
  if (!(await evalExpr(pageSend, panelOpen))) await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
  await waitForExpr(pageSend, panelOpen, 'the AI chat panel to open');
  const pastBefore = await evalExpr(pageSend, `window.__CREATIVE_NEURO_STORE__.temporal.getState().pastStates.length`);

  await send(pageSend, 'one');
  let labels = await evalExpr(pageSend, aiLabels);
  assert(labels.length === 2, 'The response created two objects in two batches', labels);
  const first = await evalExpr(pageSend, `(() => { const b = ${undoBlocks}.at(-1); return { state: b?.dataset.state, disabled: b?.querySelector('button').disabled }; })()`);
  assert(first.state === 'available' && first.disabled === false, 'The response can be undone in one click', first);
  if (screenshotsDir) {
    await sleep(200);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '79_ai_chat_undo_response.png'), Buffer.from(shot.result.data, 'base64'));
  }

  await evalExpr(pageSend, `(${undoBlocks}.at(-1).querySelector('button').click(), true)`);
  await waitForExpr(pageSend, `${aiLabels}.length === 0`, 'one click to remove every AI-created object');
  const after = await evalExpr(pageSend, `({
    past: window.__CREATIVE_NEURO_STORE__.temporal.getState().pastStates.length,
    state: ${undoBlocks}.at(-1)?.dataset.state,
  })`);
  assert(after.past === pastBefore, 'Both batches were undone, nothing more', { pastBefore, ...after });
  await waitForExpr(pageSend, `${undoBlocks}.at(-1)?.dataset.state === 'undone'`, 'the button to show the response as undone');
  console.log('  ✓ One click undoes the whole response (both batches)');

  // A later user change disables the next response's button, with the reason shown.
  await send(pageSend, 'two');
  await evalExpr(pageSend, `(() => {
    const s = window.__CREATIVE_NEURO_STORE__.getState();
    const id = s.pages[s.activePageId].nodeIds.find((n) => s.nodes[n]?.data?.label === ${JSON.stringify(`${PREFIX}two 1`)});
    s.updateNodeData(id, { label: ${JSON.stringify(`${PREFIX}two edited by user`)} });
    return true;
  })()`);
  await waitForExpr(pageSend, `${undoBlocks}.at(-1)?.dataset.state === 'superseded'`, 'the button to be disabled after a later change');
  const blocked = await evalExpr(pageSend, `(() => { const b = ${undoBlocks}.at(-1); return { disabled: b.querySelector('button').disabled, reason: b.querySelector('[data-testid="ai-chat-undo-response-reason"]')?.textContent }; })()`);
  assert(blocked.disabled && blocked.reason, 'Disabled, with an explanation', blocked);
  labels = await evalExpr(pageSend, aiLabels);
  assert(labels.length === 2, 'Nothing was undone', labels);
  console.log('  ✓ After a later change the button is disabled and explains why');

  // Clean up: undo the user edit and the two batches step by step.
  for (let i = 0; i < 3; i++) await evalExpr(pageSend, `(window.__CREATIVE_NEURO_STORE__.getState().undo(), true)`);
  await waitForExpr(pageSend, `${aiLabels}.length === 0`, 'clean-up undo');
  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), window.__CREATIVE_NEURO_AI__.setModel(null), delete window.__e2eFakeModel, true)`);
}
