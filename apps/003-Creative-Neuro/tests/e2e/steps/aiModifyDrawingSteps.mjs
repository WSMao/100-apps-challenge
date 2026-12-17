/**
 * E2E Step 85 (#282, spec #251): changing an existing flowchart with a sentence. A fake model (page
 * test hook `window.__CREATIVE_NEURO_AI__`) first draws a flow; the user then locks one step and asks
 * to "make the error steps red and add a Verify email step after Log in". The model's first batch is
 * refused by the Lock (and undone), it sends the batch again without the locked step. Result: only
 * the unlocked error step turned red, the locked step and every other step kept their position and
 * Style, the new step sits next to "Log in" without overlapping, and the panel names the locked step.
 */
import path from 'node:path';
import fs from 'node:fs';
import { dispatchKey, evalExpr, sleep, waitForExpr } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const panelOpen = `Boolean(${el('ai-chat-panel')})`;
const DRAWN = 'Drew the flow.';
const CHANGED = '"Payment error" is locked, so I left it unchanged.';

/**
 * "draw" → a small flow. "red" → recolor both error steps and insert "Verify email" after "Log in";
 * after a refused batch → the same without the locked step; after a successful batch → the final text.
 * The fake model looks the Diagram's inner ids up in the store (a real model would call read_canvas).
 */
const fakeModel = `{
  async generate(request) {
    const last = request.conversation.at(-1);
    const userText = [...request.conversation].reverse().find((e) => e.role === 'user').text;
    const drawing = userText.includes('draw');
    if (last.role === 'tool' && last.results.every((r) => r.response.status === 'ok')) {
      return { text: drawing ? ${JSON.stringify(DRAWN)} : ${JSON.stringify(CHANGED)}, toolCalls: [] };
    }
    if (drawing) {
      const node = (ref, text) => ({ name: 'create_diagram_node', args: { diagramId: 'd', ref, text } });
      const link = (sourceId, targetId) => ({ name: 'create_diagram_connector', args: { diagramId: 'd', sourceId, targetId } });
      return { toolCalls: [
        { name: 'create_diagram', args: { ref: 'd', title: 'Checkout' } },
        node('a', 'Log in'), node('b', 'Payment error'), node('c', 'Welcome'), node('e', 'Network error'),
        link('a', 'b'), link('b', 'c'), link('a', 'e'),
      ] };
    }
    const s = window.__CREATIVE_NEURO_STORE__.getState();
    const diagramId = s.pages[s.activePageId].nodeIds.find((n) => s.nodes[n]?.type === 'diagram');
    const idOf = (text) => s.nodes[diagramId].data.diagram.nodes.find((n) => n.data.label === text).id;
    const red = (text) => ({ name: 'update_diagram_node', args: { diagramId, id: idOf(text), style: { backgroundColor: '#ef4444' } } });
    const refused = last.role === 'tool';
    return { toolCalls: [
      ...(refused ? [] : [red('Payment error')]),
      red('Network error'),
      { name: 'create_diagram_node', args: { diagramId, ref: 'v', text: 'Verify email' } },
      { name: 'create_diagram_connector', args: { diagramId, sourceId: idOf('Log in'), targetId: 'v' } },
    ] };
  },
}`;

const stepsExpr = `(() => {
  const s = ${STORE}.getState();
  const id = s.pages[s.activePageId].nodeIds.find((n) => s.nodes[n]?.type === 'diagram');
  const doc = s.nodes[id].data.diagram;
  return Object.fromEntries(doc.nodes.filter((n) => n.type !== 'frame').map((n) => [n.data.label, {
    id: n.id, x: n.position.x, y: n.position.y, w: n.width ?? 0, h: n.height ?? 0,
    bg: n.data.backgroundColor ?? null, locked: Boolean(n.locked || n.data.locked),
  }]));
})()`;

async function send(pageSend, text, reply) {
  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text });
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  await waitForExpr(
    pageSend,
    `[...document.querySelectorAll('[data-testid="ai-chat-message-assistant"]')].some((m) => m.textContent.includes(${JSON.stringify(reply)}))`,
    `the AI reply "${reply}"`,
  );
}

export async function runStep85AiModifyDrawing(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 85] Verifying a flowchart changed with a sentence, keeping Lock and positions (#282)...');
  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI modify E2E'));
    s.setSelectedNodes([]);
    s.setActiveDiagramSelection(null);
    return true;
  })()`);
  await sleep(200);
  await evalExpr(pageSend, `(window.__e2eFakeModel = ${fakeModel}, window.__CREATIVE_NEURO_AI__.setModel(window.__e2eFakeModel), true)`);
  if (!(await evalExpr(pageSend, panelOpen))) await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
  await waitForExpr(pageSend, panelOpen, 'the AI chat panel to open');

  await send(pageSend, 'draw a checkout flow', DRAWN);
  // The user locks "Payment error" before asking for the change.
  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    const id = s.pages[s.activePageId].nodeIds.find((n) => s.nodes[n]?.type === 'diagram');
    s.toggleDiagramInnerLock(id, [${stepsExpr}['Payment error'].id]);
    return true;
  })()`);
  const before = await evalExpr(pageSend, stepsExpr);
  assert(before['Payment error'].locked, 'The user locked "Payment error"', before);

  await send(pageSend, 'make the error steps red and add a Verify email step after Log in', CHANGED);
  const after = await evalExpr(pageSend, stepsExpr);

  assert(after['Network error'].bg === '#ef4444', 'The unlocked error step turned red', after);
  for (const label of ['Log in', 'Payment error', 'Welcome', 'Network error']) {
    const a = after[label], b = before[label];
    assert(a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h, `"${label}" kept its position and size`, { before: b, after: a });
  }
  assert(after['Payment error'].bg === before['Payment error'].bg, 'The locked step kept its Style', after);
  const added = after['Verify email'];
  assert(added, 'The new step was added', after);
  const overlaps = Object.entries(after).filter(([label, o]) => label !== 'Verify email'
    && added.x < o.x + o.w && o.x < added.x + added.w && added.y < o.y + o.h && o.y < added.y + added.h).map(([label]) => label);
  assert(overlaps.length === 0, 'The new step does not overlap any other step', { added, overlaps });
  const login = after['Log in'];
  assert(Math.hypot(added.x - login.x, added.y - login.y) < 400, 'The new step sits next to "Log in"', { added, login });
  console.log('  ✓ Only the asked-for changes were made; positions, the locked step and its Style were kept; the new step sits next to "Log in"');

  await waitForExpr(
    pageSend,
    `[...document.querySelectorAll('[data-testid="ai-chat-lock-refusal"]')].some((n) => n.textContent.includes('Payment error'))`,
    'the panel to name the locked step',
  );
  console.log('  ✓ The panel names the locked step that was left unchanged');
  if (screenshotsDir) {
    await sleep(300);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '85_ai_modify_drawing.png'), Buffer.from(shot.result.data, 'base64'));
  }

  await evalExpr(pageSend, `(() => {
    window.__CREATIVE_NEURO_AI__.setModel(null);
    delete window.__e2eFakeModel;
    return true;
  })()`);
  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
  await waitForExpr(pageSend, `!${panelOpen}`, 'the panel to close');
}
