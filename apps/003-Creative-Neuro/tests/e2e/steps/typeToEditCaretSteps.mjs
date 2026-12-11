/**
 * E2E Step 73 (#216): typing on a selected node (no caret yet) starts editing with the typed text,
 * and fast typing leaves the caret after the last character, for shapes and text notes, whether
 * the first key is a character or a space.
 */

import { evalExpr, waitForExpr } from './cdpHelpers.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';

/** keyDown with text inserts the character the way a real key press does. */
const keyEvents = (ch) => {
  const code = ch === ' ' ? 'Space' : `Digit${ch}`;
  return [
    { type: 'keyDown', key: ch, code, text: ch, unmodifiedText: ch },
    { type: 'keyUp', key: ch, code },
  ];
};

async function typeFast(pageSend, text) {
  // No waits between keys: the next key arrives before the browser paints a frame.
  for (const ch of text) {
    for (const event of keyEvents(ch)) await pageSend('Input.dispatchKeyEvent', event);
  }
}

async function check(pageSend, type, keys, expected) {
  const id = await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setEditingNodeId(null);
    const id = s.addNode({ type: ${JSON.stringify(type)}, position: { x: 200, y: 200 }, width: 160, height: 60, data: { label: 'Existing', text: 'Existing' } });
    s.setSelectedNodes([id]);
    return id;
  })()`);
  const field = `document.querySelector('.react-flow__node[data-id="${id}"]').querySelector('input, textarea')`;
  await waitForExpr(pageSend, `document.activeElement === ${field}`, `the ${type} field to take focus`);

  await typeFast(pageSend, keys);
  await new Promise((r) => setTimeout(r, 300)); // any deferred caret move has run by now

  const state = await evalExpr(pageSend, `(() => {
    const el = ${field};
    return { value: el.value, start: el.selectionStart, end: el.selectionEnd };
  })()`);
  const len = expected.length;
  if (state.value !== expected || state.start !== len || state.end !== len) {
    throw new Error(`Typing ${JSON.stringify(keys)} on a selected ${type} should give ${JSON.stringify(expected)} with the caret at the end: ${JSON.stringify(state)}`);
  }

  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await evalExpr(pageSend, `(${STORE}.getState().deleteNodes([${JSON.stringify(id)}]), true)`);
  console.log(`  ✓ ${type}: typing ${JSON.stringify(keys)} fast gives ${JSON.stringify(expected)}, caret at the end`);
}

export async function runStep73TypeToEditCaret(pageSend) {
  console.log('\n[E2E Step 73] Verifying the caret after typing on a selected node (#216)...');
  await check(pageSend, 'shape', '123', '123');
  await check(pageSend, 'shape', ' 45', 'Existing 45');
  await check(pageSend, 'text', '123', '123');
  await check(pageSend, 'text', ' 45', 'Existing 45');
  console.log('  ✓ Step 73 passed');
}
