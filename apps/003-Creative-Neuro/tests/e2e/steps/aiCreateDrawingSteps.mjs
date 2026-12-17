/**
 * E2E Step 82 (#279, spec #251): creating a flowchart from a description. A fake model (page test
 * hook `window.__CREATIVE_NEURO_AI__`) answers "draw a sign-up flow" with a Diagram drawn without
 * coordinates and without asking for Auto Layout, plus a Frame (subgraph). The Diagram appears laid
 * out, its Mermaid panel shows the same content, and the result is edited with a real click and
 * the Delete key (then ⌘Z brings the step back).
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
const REPLY = 'Drew the sign-up flow.';

/** First call → the whole flowchart in one batch; after the tool results → the final text. */
const fakeModel = `{
  async generate(request) {
    if (request.conversation.at(-1).role !== 'user') return { text: ${JSON.stringify(REPLY)}, toolCalls: [] };
    const node = (ref, text, shape) => ({ name: 'create_diagram_node', args: { diagramId: 'd', ref, text, ...(shape ? { shape } : {}) } });
    const link = (sourceId, targetId, label) => ({ name: 'create_diagram_connector', args: { diagramId: 'd', sourceId, targetId, ...(label ? { label } : {}) } });
    return { toolCalls: [
      { name: 'create_diagram', args: { ref: 'd', title: 'Sign-up flow' } },
      node('a', 'Enter email'),
      node('b', 'Email valid?', 'diamond'),
      node('c', 'Send verification'),
      node('e', 'Show error'),
      node('w', 'Welcome'),
      link('a', 'b'), link('b', 'c', 'Yes'), link('b', 'e', 'No'), link('c', 'w'),
      { name: 'create_diagram_frame', args: { diagramId: 'd', title: 'Account', ids: ['a', 'b', 'e'], direction: 'TB' } },
    ] };
  },
}`;

const diagramExpr = `(() => {
  const s = ${STORE}.getState();
  const id = s.pages[s.activePageId].nodeIds.find((n) => s.nodes[n]?.type === 'diagram');
  return id ? { id, doc: s.nodes[id].data.diagram } : null;
})()`;

export async function runStep82AiCreateDrawing(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 82] Verifying a flowchart created from a description with a fake model (#279)...');
  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI drawing E2E'));
    s.setSelectedNodes([]);
    s.setActiveDiagramSelection(null);
    return true;
  })()`);
  await sleep(200);
  await evalExpr(pageSend, `(window.__e2eFakeModel = ${fakeModel}, window.__CREATIVE_NEURO_AI__.setModel(window.__e2eFakeModel), true)`);
  if (!(await evalExpr(pageSend, panelOpen))) await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
  await waitForExpr(pageSend, panelOpen, 'the AI chat panel to open');

  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'draw a sign-up flow' });
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  await waitForExpr(
    pageSend,
    `[...document.querySelectorAll('[data-testid="ai-chat-message-assistant"]')].some((m) => m.textContent.includes(${JSON.stringify(REPLY)}))`,
    'the AI reply in the panel',
  );

  // Laid out: no two steps overlap, and the flow runs top to bottom.
  const layout = await evalExpr(pageSend, `(() => {
    const { doc } = ${diagramExpr};
    const abs = (n) => { let x = n.position.x, y = n.position.y, p = n.parentId;
      while (p) { const f = doc.nodes.find((m) => m.id === p); x += f.position.x; y += f.position.y; p = f.parentId; }
      return { label: n.data.label, x, y, w: n.width ?? n.measured?.width ?? 0, h: n.height ?? n.measured?.height ?? 0, parentId: n.parentId ?? null }; };
    const steps = doc.nodes.filter((n) => n.type !== 'frame').map(abs);
    const overlaps = [];
    for (const a of steps) for (const b of steps) if (a.label < b.label && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) overlaps.push([a.label, b.label]);
    const by = Object.fromEntries(steps.map((s) => [s.label, s]));
    return { overlaps, count: steps.length, down: by['Enter email'].y < by['Email valid?'].y && by['Email valid?'].y < by['Send verification'].y && by['Send verification'].y < by['Welcome'].y,
      frames: doc.nodes.filter((n) => n.type === 'frame').map((f) => f.data.title) };
  })()`);
  assert(layout.count === 5 && layout.overlaps.length === 0, 'The Diagram is laid out: no steps overlap', layout);
  assert(layout.down, 'The flow runs top to bottom', layout);
  assert(layout.frames.join() === 'Account', 'The Frame (subgraph) is there', layout);
  console.log('  ✓ The AI-created Diagram is laid out with its Frame, without coordinates from the model');

  // The Diagram and its steps are on the canvas; the Mermaid panel shows the same content.
  const { id: diagramId } = await evalExpr(pageSend, diagramExpr);
  await evalExpr(pageSend, `(window.dispatchEvent(new CustomEvent('creative-neuro:ensure-node-visible', { detail: { nodeId: ${JSON.stringify(diagramId)} } })), true)`);
  await evalExpr(pageSend, `(${STORE}.getState().setDiagramMermaidPanelOpen(${JSON.stringify(diagramId)}, true), true)`);
  await waitForExpr(
    pageSend,
    `(() => { const text = [...document.querySelectorAll('.cm-content')].map((c) => c.textContent).join('\\n');
      return ['subgraph', 'Account', 'Enter email', 'Email valid?', 'Welcome'].every((t) => text.includes(t)); })()`,
    'the Mermaid panel to show the AI-drawn steps and subgraph',
  );
  console.log('  ✓ The Mermaid panel shows the AI-drawn steps and the subgraph');
  if (screenshotsDir) {
    await sleep(300);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '82_ai_create_drawing.png'), Buffer.from(shot.result.data, 'base64'));
  }

  // Editable by hand: a real click selects the first step, Delete removes it, ⌘Z brings it back.
  await evalExpr(pageSend, `(${STORE}.getState().setDiagramMermaidPanelOpen(${JSON.stringify(diagramId)}, false), true)`);
  await sleep(300);
  const stepId = await evalExpr(pageSend, `${diagramExpr}.doc.nodes.find((n) => n.data.label === 'Enter email').id`);
  const step = await evalExpr(pageSend, `(() => {
    const r = document.querySelector("[data-testid='diagram-inner-node-${stepId}']")?.getBoundingClientRect();
    return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  })()`);
  assert(step, 'The "Enter email" step is drawn on the canvas');
  await clickAt(pageSend, step.x, step.y);
  await waitForExpr(pageSend, `(${STORE}.getState().activeDiagramSelection?.nodeIds ?? []).includes(${JSON.stringify(stepId)})`, 'a click to select the AI-created step');
  await dispatchKey(pageSend, { key: 'Delete', code: 'Delete', keyCode: 46 });
  await waitForExpr(pageSend, `!${diagramExpr}.doc.nodes.some((n) => n.id === ${JSON.stringify(stepId)})`, 'Delete to remove the selected step');
  await pressModKey(pageSend, 'z', 90);
  await waitForExpr(pageSend, `${diagramExpr}.doc.nodes.some((n) => n.id === ${JSON.stringify(stepId)})`, '⌘Z to bring the step back');
  console.log('  ✓ The result is edited by hand: click + Delete removes a step, ⌘Z restores it');

  await evalExpr(pageSend, `(() => {
    ${STORE}.getState().setActiveDiagramSelection(null);
    window.__CREATIVE_NEURO_AI__.setModel(null);
    delete window.__e2eFakeModel;
    return true;
  })()`);
  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
  await waitForExpr(pageSend, `!${panelOpen}`, 'the panel to close');
}
