/**
 * E2E Step 82 (#280, spec #251): MindMap topic right-click "AI expand". A fake model (page test hook
 * `window.__CREATIVE_NEURO_AI__`) first builds a MindMap; a real right-click on a topic opens the
 * menu, "AI expand" opens the panel with the request prefilled (not sent) and the input focused;
 * Enter sends it with the topic's hidden context, and the AI grows the topic's children in one
 * Undo step. A locked topic shows the item disabled.
 */
import path from 'node:path';
import fs from 'node:fs';
import { dispatchKey, evalExpr, waitForExpr, sleep } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const STORE = 'window.__CREATIVE_NEURO_STORE__';
const panelOpen = `Boolean(${el('ai-chat-panel')})`;
const IDEAS = ['Beach', 'Museum', 'Market'];

/**
 * Without app context: build a MindMap "Trip" → Food, Hotel. With app context (an "AI expand"
 * request): add three ideas below the topic it names. Records the user entries it receives.
 */
const fakeModel = `{
  received: [],
  async generate(request) {
    const conversation = request.conversation;
    const userIndex = conversation.map((e) => e.role).lastIndexOf('user');
    const user = conversation[userIndex];
    if (conversation.length - 1 > userIndex) return { text: 'Done.', toolCalls: [] };
    this.received.push(user);
    if (!user.context) {
      return { toolCalls: [
        { name: 'create_mindmap', args: { x: 120, y: 120, text: 'Trip', ref: 'mm' } },
        { name: 'add_mindmap_children', args: { mindmapId: 'mm', children: [{ text: 'Food' }, { text: 'Hotel' }] } },
      ] };
    }
    const ctx = JSON.parse(user.context.slice(user.context.indexOf('{')));
    return { toolCalls: [{ name: 'add_mindmap_children', args: {
      mindmapId: ctx.mindmapId, parentId: ctx.topic.id, children: ${JSON.stringify(IDEAS)}.map((text) => ({ text })) } }] };
  },
}`;

const mindMapInfo = `(() => {
  const s = ${STORE}.getState();
  const id = s.pages[s.activePageId].nodeIds.find((nid) => s.nodes[nid]?.type === 'mindmap');
  const doc = id && s.nodes[id].data.mindmap;
  if (!doc) return null;
  const byText = (t) => doc.nodes.find((n) => n.data.label === t)?.id;
  const childrenOf = (pid) => doc.edges.filter((e) => e.source === pid && (e.data?.edgeKind || 'branch') === 'branch')
    .map((e) => doc.nodes.find((n) => n.id === e.target)?.data.label);
  return { id, mode: doc.mode, food: byText('Food'), hotel: byText('Hotel'), hotelChildren: childrenOf(byText('Hotel')) };
})()`;

async function rightClickTopic(pageSend, nodeId) {
  const rect = await evalExpr(pageSend, `(() => {
    const r = document.querySelector('[data-testid="mindmap-inner-node-${nodeId}"]')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  })()`);
  assert(rect, 'The topic is on screen', nodeId);
  const at = { x: Math.round(rect.x), y: Math.round(rect.y) };
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at, button: 'none', buttons: 0 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, button: 'right', buttons: 2, clickCount: 1 });
  await sleep(30);
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button: 'right', buttons: 0, clickCount: 1 });
  await waitForExpr(pageSend, `Boolean(${el('mindmap-ctx-ai-expand')})`, 'the topic menu with "AI expand"');
}

export async function runStep82AiExpandTopic(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 82] Verifying MindMap topic right-click "AI expand" (#280)...');
  const startPage = await evalExpr(pageSend, `${STORE}.getState().activePageId`);
  const ownPage = await evalExpr(pageSend, `${STORE}.getState().addPage('AI expand E2E')`);
  await evalExpr(pageSend, `(window.__e2eFakeModel = ${fakeModel}, window.__CREATIVE_NEURO_AI__.setModel(window.__e2eFakeModel), true)`);
  if (!(await evalExpr(pageSend, panelOpen))) await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
  await waitForExpr(pageSend, panelOpen, 'the AI chat panel to open');

  // Set up: the AI builds a MindMap; then close the panel and switch the MindMap to editing.
  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'make a trip mind map' });
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  await waitForExpr(pageSend, `(${mindMapInfo})?.hotel !== undefined && !${el('ai-chat-status')}`, 'the MindMap to be built');
  let info = await evalExpr(pageSend, mindMapInfo);
  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), ${STORE}.getState().setMindMapMode(['${info.id}'], 'editing'), true)`);
  await waitForExpr(pageSend, `!${panelOpen} && Boolean(document.querySelector('[data-testid="mindmap-inner-node-${info.hotel}"]'))`, 'the MindMap topics');
  await sleep(200);

  // 1. Locked topic: the item is there but disabled.
  await evalExpr(pageSend, `(${STORE}.getState().updateMindMapInnerNode(['${info.id}'], '${info.food}', { locked: true, data: { locked: true } }), true)`);
  await rightClickTopic(pageSend, info.food);
  assert(await evalExpr(pageSend, `${el('mindmap-ctx-ai-expand')}.disabled`), '"AI expand" is disabled on a locked topic');
  // Close the menu (a mousedown outside it), so the next one is really new.
  await evalExpr(pageSend, `(document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })), true)`);
  await waitForExpr(pageSend, `!${el('mindmap-node-context-menu')}`, 'the menu to close');
  await evalExpr(pageSend, `(${STORE}.getState().updateMindMapInnerNode(['${info.id}'], '${info.food}', { locked: false, data: { locked: false } }), true)`);
  console.log('  ✓ "AI expand" is disabled on a locked topic');

  // 2. "AI expand" on Hotel: panel opens, request prefilled and focused, nothing sent.
  await rightClickTopic(pageSend, info.hotel);
  assert(!(await evalExpr(pageSend, `${el('mindmap-ctx-ai-expand')}.disabled`)), '"AI expand" is enabled on an unlocked topic');
  await evalExpr(pageSend, `(${el('mindmap-ctx-ai-expand')}.click(), true)`);
  await waitForExpr(pageSend, `${panelOpen} && document.activeElement === ${el('ai-chat-input')}`, 'the focused AI chat input');
  const prefill = await evalExpr(pageSend, `${el('ai-chat-input')}.value`);
  assert(prefill === 'Expand "Hotel" with at most 5 new ideas, 1 level deep.', 'The request is prefilled', prefill);
  await sleep(150);
  const sent = await evalExpr(pageSend, `({ running: Boolean(${el('ai-chat-status')}), received: window.__e2eFakeModel.received.length,
    inTranscript: [...document.querySelectorAll('[data-testid="ai-chat-message-user"]')].filter((m) => m.textContent.includes('Expand "Hotel"')).length })`);
  assert(!sent.running && sent.received === 1 && sent.inTranscript === 0, 'Nothing is sent until Enter', sent);
  console.log('  ✓ "AI expand" opens the panel with the request prefilled and focused, not sent');
  if (screenshotsDir) {
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '82_ai_expand_prefilled.png'), Buffer.from(shot.result.data, 'base64'));
  }

  // 3. Enter: the request goes with the hidden context; the AI grows Hotel's children in one Undo step.
  const pastBefore = await evalExpr(pageSend, `${STORE}.temporal.getState().pastStates.length`);
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  await waitForExpr(pageSend, `(${mindMapInfo}).hotelChildren.length === 3 && !${el('ai-chat-status')}`, 'the new ideas under Hotel');
  info = await evalExpr(pageSend, mindMapInfo);
  assert(JSON.stringify(info.hotelChildren) === JSON.stringify(IDEAS), 'The ideas grew under Hotel', info.hotelChildren);
  const pastAfter = await evalExpr(pageSend, `${STORE}.temporal.getState().pastStates.length`);
  assert(pastAfter === pastBefore + 1, 'One Undo step for the response', { pastBefore, pastAfter });
  const received = await evalExpr(pageSend, `window.__e2eFakeModel.received[1]`);
  assert(received?.text === prefill && received.context?.includes(`"id":"${info.hotel}"`), 'The model got the request and the topic context', received);
  const shown = await evalExpr(pageSend, `({ input: ${el('ai-chat-input')}.value,
    transcript: document.querySelector('[data-testid="ai-chat-messages"]').textContent.includes('App context') })`);
  assert(shown.input === '' && !shown.transcript, 'The context is neither in the input nor in the transcript', shown);
  console.log('  ✓ Enter sends with the hidden topic context; the ideas grow in one Undo step');
  if (screenshotsDir) {
    await sleep(200);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '82_ai_expand_done.png'), Buffer.from(shot.result.data, 'base64'));
  }

  // Leave the app as later steps expect it: the start Page, without this step's Page and panel.
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setModel(null), delete window.__e2eFakeModel, ${el('ai-chat-close-btn')}?.click(),
    ${STORE}.getState().setActivePage('${startPage}'), ${STORE}.getState().deletePage('${ownPage}'), true)`);
  await waitForExpr(pageSend, `!${panelOpen} && !${STORE}.getState().pages['${ownPage}']`, 'the clean-up');
}
