/**
 * E2E Step 78 (#267, spec #249): multi-turn conversation. A fake model (page test hook
 * `window.__CREATIVE_NEURO_AI__`) records what it receives: the second message is sent with the
 * first turn; "New conversation" empties the panel and the next message starts fresh.
 */
import { dispatchKey, evalExpr, pressModKey, waitForExpr } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const panelOpen = `Boolean(${el('ai-chat-panel')})`;
const messageCount = `document.querySelectorAll('[data-testid^="ai-chat-message-"]').length`;

/** Answers every message with text; records the user texts each call saw. */
const fakeModel = `{
  calls: [],
  async generate(request) {
    const users = request.conversation.filter((e) => e.role === 'user').map((e) => e.text);
    this.calls.push(users);
    return { text: 'Reply ' + this.calls.length, toolCalls: [] };
  },
}`;

async function sendMessage(pageSend, text, replyNumber) {
  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text });
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  await waitForExpr(
    pageSend,
    `[...document.querySelectorAll('[data-testid="ai-chat-message-assistant"]')].some((m) => m.textContent.includes('Reply ${replyNumber}'))`,
    `the AI reply to "${text}"`,
  );
}

export async function runStep78AiChatConversation(pageSend) {
  console.log('\n[E2E Step 78] Verifying the multi-turn AI conversation and New conversation (#267)...');
  await evalExpr(pageSend, `(window.__e2eFakeModel = ${fakeModel}, window.__CREATIVE_NEURO_AI__.setModel(window.__e2eFakeModel), true)`);
  if (!(await evalExpr(pageSend, panelOpen))) await pressModKey(pageSend, 'j', 74);
  await waitForExpr(pageSend, panelOpen, 'the AI chat panel to open');

  // Start from an empty conversation (an earlier step may have chatted already).
  if ((await evalExpr(pageSend, messageCount)) > 0) {
    await evalExpr(pageSend, `(${el('ai-chat-new-conversation-btn')}.click(), true)`);
  }
  await waitForExpr(pageSend, `${messageCount} === 0`, 'New conversation to empty the panel');
  assert(await evalExpr(pageSend, `${el('ai-chat-new-conversation-btn')}.disabled`), 'New conversation is disabled when there is nothing to clear');

  await sendMessage(pageSend, 'add a rectangle that says Start', 1);
  await sendMessage(pageSend, 'make it blue', 2);
  const calls = await evalExpr(pageSend, `window.__e2eFakeModel.calls`);
  assert(
    JSON.stringify(calls[1]) === JSON.stringify(['add a rectangle that says Start', 'make it blue']),
    'The second message is sent with the first turn',
    calls,
  );
  console.log('  ✓ The second message reaches the model together with the earlier turn');

  await evalExpr(pageSend, `(${el('ai-chat-new-conversation-btn')}.click(), true)`);
  await waitForExpr(pageSend, `${messageCount} === 0`, 'New conversation to empty the panel');
  await sendMessage(pageSend, 'draw a circle', 3);
  const fresh = await evalExpr(pageSend, `window.__e2eFakeModel.calls[2]`);
  assert(JSON.stringify(fresh) === JSON.stringify(['draw a circle']), 'After New conversation the next message starts fresh', fresh);
  console.log('  ✓ New conversation clears the history; the next message starts fresh');

  await evalExpr(pageSend, `(${el('ai-chat-new-conversation-btn')}.click(), true)`);
  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
  await waitForExpr(pageSend, `!${panelOpen}`, 'the panel to close');
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setModel(null), delete window.__e2eFakeModel, true)`);
}
