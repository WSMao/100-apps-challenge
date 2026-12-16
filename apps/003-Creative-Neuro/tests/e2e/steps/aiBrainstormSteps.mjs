/**
 * E2E Step 83 (#283, spec #251): brainstorming in the chat with a given number of ideas. A MindMap
 * topic is selected with a real click, then "brainstorm 4 ideas" is typed in the AI chat. The fake
 * model (page test hook `window.__CREATIVE_NEURO_AI__`) finds the selected topic in the Page summary
 * it is sent and adds that many ideas below it in one call. The ideas appear in the MindMap at
 * once, laid out without overlapping, and one ⌘Z removes them all.
 */
import path from 'node:path';
import fs from 'node:fs';
import { clickAt, dispatchKey, evalExpr, pressModKey, sleep, waitForExpr } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const panelOpen = `Boolean(${el('ai-chat-panel')})`;
const REPLY = 'Added the ideas.';
const NO_SELECTION = 'No topic is selected.';

/**
 * First call → as many ideas as the message asks for, below the selected topic (found in the Page
 * summary's MindMap tree); after the tool results → the final text.
 */
const fakeModel = `{
  async generate(request) {
    const last = request.conversation.at(-1);
    if (last.role !== 'user') return { text: ${JSON.stringify(REPLY)}, toolCalls: [] };
    const mindmap = request.canvas.mindmap;
    const findSelected = (topics) => {
      for (const t of topics ?? []) { if (t.selected) return t; const inner = findSelected(t.children); if (inner) return inner; }
      return null;
    };
    const topic = mindmap && findSelected(mindmap.topics);
    if (!topic) return { text: ${JSON.stringify(NO_SELECTION)}, toolCalls: [] };
    const count = Number(/(\\d+)/.exec(last.text)?.[1] ?? 5);
    const children = Array.from({ length: count }, (_, i) => ({ text: 'Idea ' + (i + 1) }));
    return { toolCalls: [{ name: 'add_mindmap_children', args: { mindmapId: mindmap.id, parentId: topic.id, children } }] };
  },
}`;

const childrenOf = (mmId, parentId) => `(() => {
  const doc = ${STORE}.getState().nodes[${JSON.stringify(mmId)}].data.mindmap;
  return doc.edges.filter((e) => e.source === ${JSON.stringify(parentId)} && (e.data?.edgeKind ?? 'branch') === 'branch')
    .map((e) => doc.nodes.find((n) => n.id === e.target)?.data.label);
})()`;

export async function runStep83AiBrainstorm(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 83] Verifying brainstorming a given number of ideas from the chat with a fake model (#283)...');
  const ids = await evalExpr(pageSend, `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI brainstorm E2E'));
    await sleep(250);
    const mmId = ${STORE}.getState().addNode({ type: 'mindmap', position: { x: 80, y: 80 }, width: 900, height: 560, data: { label: 'Trip', title: 'Trip' } });
    ${STORE}.getState().setMindMapMode([mmId], 'editing');
    const rootId = ${STORE}.getState().nodes[mmId].data.mindmap.mainRootId;
    const food = ${STORE}.getState().addMindMapChild([mmId], rootId, 'Food');
    ${STORE}.getState().addMindMapChild([mmId], rootId, 'Hotels');
    ${STORE}.getState().setSelectedNodes([]);
    ${STORE}.getState().setActiveMindMapSelection(null);
    ${STORE}.getState().setActiveDiagramSelection(null);
    await sleep(400);
    return { mmId, food };
  })()`);
  assert(ids?.mmId && ids.food, 'The MindMap fixture is seeded', ids);

  await evalExpr(pageSend, `(window.__e2eFakeModel = ${fakeModel}, window.__CREATIVE_NEURO_AI__.setModel(window.__e2eFakeModel), true)`);
  if (!(await evalExpr(pageSend, panelOpen))) await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
  await waitForExpr(pageSend, panelOpen, 'the AI chat panel to open');
  await evalExpr(pageSend, `(window.dispatchEvent(new CustomEvent('creative-neuro:ensure-node-visible', { detail: { nodeId: ${JSON.stringify(ids.mmId)} } })), true)`);
  await sleep(400);

  // A real click selects the "Food" topic.
  const food = await evalExpr(pageSend, `(() => {
    const r = document.querySelector("[data-testid='mindmap-inner-node-${ids.food}']")?.getBoundingClientRect();
    return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  })()`);
  assert(food, 'The "Food" topic is drawn on the canvas');
  await clickAt(pageSend, food.x, food.y);
  await waitForExpr(pageSend, `(${STORE}.getState().activeMindMapSelection?.nodeIds ?? []).includes(${JSON.stringify(ids.food)})`, 'a click to select the "Food" topic');

  const pastBefore = await evalExpr(pageSend, `${STORE}.temporal.getState().pastStates.length`);
  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'brainstorm 4 ideas' });
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  await waitForExpr(
    pageSend,
    `[...document.querySelectorAll('[data-testid="ai-chat-message-assistant"]')].some((m) => m.textContent.includes(${JSON.stringify(REPLY)}) || m.textContent.includes(${JSON.stringify(NO_SELECTION)}))`,
    'the AI reply in the panel',
  );
  const sawSelection = await evalExpr(pageSend, `![...document.querySelectorAll('[data-testid="ai-chat-message-assistant"]')].some((m) => m.textContent.includes(${JSON.stringify(NO_SELECTION)}))`);
  assert(sawSelection, 'The AI is told which MindMap topic is selected');

  const kids = await evalExpr(pageSend, childrenOf(ids.mmId, ids.food));
  assert(kids.join() === 'Idea 1,Idea 2,Idea 3,Idea 4', 'The selected topic grows exactly the 4 ideas asked for', kids);
  const pastAfter = await evalExpr(pageSend, `${STORE}.temporal.getState().pastStates.length`);
  assert(pastAfter === pastBefore + 1, 'The ideas are added as one Undo step', { pastBefore, pastAfter });
  console.log('  ✓ "brainstorm 4 ideas" grows 4 ideas below the selected topic, as one Undo step');

  // Laid out: every new idea is drawn, and no two topics overlap.
  await sleep(500);
  const layout = await evalExpr(pageSend, `(() => {
    const doc = ${STORE}.getState().nodes[${JSON.stringify(ids.mmId)}].data.mindmap;
    const boxes = doc.nodes.map((n) => { const r = document.querySelector("[data-testid='mindmap-inner-node-" + n.id + "']")?.getBoundingClientRect();
      return r && r.width > 0 ? { label: n.data.label, x: r.left, y: r.top, w: r.width, h: r.height } : { label: n.data.label, missing: true }; });
    const overlaps = [];
    for (const a of boxes) for (const b of boxes) if (!a.missing && !b.missing && a.label < b.label && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) overlaps.push([a.label, b.label]);
    return { missing: boxes.filter((b) => b.missing).map((b) => b.label), overlaps };
  })()`);
  assert(layout.missing.length === 0 && layout.overlaps.length === 0, 'The new ideas are drawn and laid out without overlapping', layout);
  console.log('  ✓ The new ideas are drawn in the MindMap, laid out without overlapping');
  if (screenshotsDir) {
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '83_ai_brainstorm.png'), Buffer.from(shot.result.data, 'base64'));
  }

  // One ⌘Z (with the canvas focused) removes all the ideas.
  await evalExpr(pageSend, `(document.activeElement?.blur(), true)`);
  await pressModKey(pageSend, 'z', 90);
  await waitForExpr(pageSend, `${childrenOf(ids.mmId, ids.food)}.length === 0`, 'one ⌘Z to remove all the new ideas');
  console.log('  ✓ One ⌘Z removes all the new ideas');

  await evalExpr(pageSend, `(() => {
    ${STORE}.getState().setActiveMindMapSelection(null);
    window.__CREATIVE_NEURO_AI__.setModel(null);
    delete window.__e2eFakeModel;
    return true;
  })()`);
  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
  await waitForExpr(pageSend, `!${panelOpen}`, 'the panel to close');
}
