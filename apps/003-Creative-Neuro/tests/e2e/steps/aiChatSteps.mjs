/**
 * E2E Step 75 (#271, spec #249): the AI chat panel, smallest slice. A fake model is injected
 * through the page test hook `window.__CREATIVE_NEURO_AI__` (the E2E build has no `/api/ai`).
 * Open/close from the Header and ⌘J, the canvas stays usable, Shift+Enter is a newline, Enter
 * sends, the AI-created rectangle appears on the canvas, ⌘Z undoes it.
 */
import path from 'node:path';
import fs from 'node:fs';
import { dispatchKey, evalExpr, pressModKey, waitForExpr, clickAt, sleep } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const panelOpen = `Boolean(${el('ai-chat-panel')})`;
const LABEL = 'Start (from AI)';
const REPLY = 'Done: I added a rectangle that says Start.';

/** The fake model: first call → create the rectangle; after the tool result → final text. */
const fakeModel = `{
  calls: [],
  async generate(request) {
    this.calls.push({ last: request.conversation.at(-1), objects: request.canvas.objects.length });
    const last = request.conversation.at(-1);
    if (last.role === 'user') {
      return { toolCalls: [{ name: 'create_shape', args: { shape: 'rectangle', text: ${JSON.stringify(LABEL)} } }] };
    }
    return { text: ${JSON.stringify(REPLY)}, toolCalls: [] };
  },
}`;

const aiNodeIds = `(() => {
  const s = window.__CREATIVE_NEURO_STORE__.getState();
  return s.pages[s.activePageId].nodeIds.filter((id) => s.nodes[id]?.data?.label === ${JSON.stringify(LABEL)});
})()`;

async function toggleWithShortcut(pageSend) {
  await pressModKey(pageSend, 'j', 74);
}

export async function runStep75AiChat(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 75] Verifying the AI chat panel with a fake model (#271)...');
  assert(await evalExpr(pageSend, `typeof window.__CREATIVE_NEURO_AI__?.setModel === 'function'`), 'The page exposes the AI test hook');
  await evalExpr(pageSend, `(window.__e2eFakeModel = ${fakeModel}, window.__CREATIVE_NEURO_AI__.setModel(window.__e2eFakeModel), true)`);

  // Open and close: Header button, then ⌘J.
  assert(!(await evalExpr(pageSend, panelOpen)), 'The panel starts closed');
  await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
  await waitForExpr(pageSend, panelOpen, 'the panel to open from the Header');
  await toggleWithShortcut(pageSend);
  await waitForExpr(pageSend, `!${panelOpen}`, 'the panel to close with ⌘J');
  await toggleWithShortcut(pageSend);
  await waitForExpr(pageSend, panelOpen, 'the panel to open with ⌘J');
  console.log('  ✓ The panel opens/closes from the Header button and ⌘J');

  // The canvas stays usable: the panel sits beside it, and clicking an object still selects it.
  const layout = await evalExpr(pageSend, `(() => {
    const panel = ${el('ai-chat-panel')}.getBoundingClientRect();
    const canvas = document.querySelector('.react-flow').getBoundingClientRect();
    const node = [...document.querySelectorAll('.react-flow__node')].find((n) => {
      const r = n.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return r.width > 20 && x > canvas.left + 80 && x < canvas.right - 20 && y > canvas.top + 20 && y < canvas.bottom - 60
        && n.contains(document.elementFromPoint(x, y)) && !n.querySelector('.react-flow__node');
    });
    const r = node?.getBoundingClientRect();
    return { panelLeft: panel.left, canvasRight: canvas.right, canvasWidth: canvas.width, nodeId: node?.dataset.id,
      x: r && r.left + r.width / 2, y: r && r.top + r.height / 2 };
  })()`);
  assert(layout.canvasRight <= layout.panelLeft + 1 && layout.canvasWidth > 300, 'The panel sits beside the canvas, not over it', layout);
  assert(layout.nodeId, 'A visible object to click', layout);
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_STORE__.getState().setSelectedNodes([]), true)`);
  await clickAt(pageSend, layout.x, layout.y);
  await waitForExpr(pageSend, `window.__CREATIVE_NEURO_STORE__.getState().selectedNodeIds.includes(${JSON.stringify(layout.nodeId)})`, 'a click on the canvas to select an object while the panel is open');
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_STORE__.getState().setSelectedNodes([]), true)`);
  console.log('  ✓ The canvas stays usable beside the open panel');

  // Shift+Enter inserts a newline; Enter sends.
  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'add a rectangle' });
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, modifiers: 8, text: '\r' });
  await pageSend('Input.insertText', { text: 'that says Start' });
  const typed = await evalExpr(pageSend, `${el('ai-chat-input')}.value`);
  assert(typed === 'add a rectangle\nthat says Start', 'Shift+Enter inserts a newline instead of sending', typed);
  assert((await evalExpr(pageSend, `document.querySelectorAll('[data-testid="ai-chat-message-user"]').length`)) === 0, 'Nothing was sent yet');

  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  await waitForExpr(pageSend, `[...document.querySelectorAll('[data-testid="ai-chat-message-assistant"]')].some((m) => m.textContent.includes(${JSON.stringify(REPLY)}))`, 'the AI reply in the panel');
  const sent = await evalExpr(pageSend, `({
    user: document.querySelector('[data-testid="ai-chat-message-user"]')?.textContent,
    input: ${el('ai-chat-input')}.value,
    modelCalls: window.__e2eFakeModel.calls.length,
  })`);
  assert(sent.user?.includes('add a rectangle') && sent.user.includes('that says Start'), 'The sent message is shown', sent);
  assert(sent.input === '', 'Sending clears the input', sent);
  assert(sent.modelCalls === 2, 'Two model calls: the tool call, then the final text', sent);

  const ids = await evalExpr(pageSend, aiNodeIds);
  assert(ids.length === 1, 'The AI-created rectangle is on the current Page', ids);
  await waitForExpr(pageSend, `Boolean(document.querySelector('.react-flow__node[data-id="${ids[0]}"]'))`, 'the rectangle on the canvas');
  console.log('  ✓ Enter sends; the AI-created rectangle appears on the canvas and the reply is shown');
  if (screenshotsDir) {
    await sleep(200);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '75_ai_chat_panel.png'), Buffer.from(shot.result.data, 'base64'));
  }

  // ⌘Z (outside the chat input) undoes the AI's change.
  await evalExpr(pageSend, `(document.activeElement?.blur(), true)`);
  await pressModKey(pageSend, 'z', 90);
  await waitForExpr(pageSend, `${aiNodeIds}.length === 0`, '⌘Z to undo the AI-created rectangle');
  console.log('  ✓ ⌘Z undoes the AI change');

  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
  await waitForExpr(pageSend, `!${panelOpen}`, 'the close button to close the panel');
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setModel(null), delete window.__e2eFakeModel, true)`);
  console.log('  ✓ The panel closes from its close button');
}
