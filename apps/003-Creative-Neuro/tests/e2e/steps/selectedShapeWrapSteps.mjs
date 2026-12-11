/**
 * E2E Step 74 (#219): a long label that wraps inside its shape keeps wrapping while the shape is
 * selected (not editing), and pressing Space to start editing shows the caret at the end inside
 * the shape.
 */

import { evalExpr, waitForExpr } from './cdpHelpers.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const LONG = 'A long label that cannot fit on one line inside this shape';

export async function runStep74SelectedShapeWrap(pageSend) {
  console.log('\n[E2E Step 74] Verifying a selected long-label shape keeps its wrapping (#219)...');
  const id = await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setEditingNodeId(null);
    s.setViewport({ x: 0, y: 0, zoom: 1 });
    const id = s.addNode({ type: 'shape', position: { x: 200, y: 200 }, width: 160, height: 80, data: { label: ${JSON.stringify(LONG)} } });
    s.setSelectedNodes([]);
    return id;
  })()`);
  const node = `document.querySelector('.react-flow__node[data-id="${id}"]')`;
  const input = `${node}.querySelector('input')`;
  // The label the user sees: the visible element holding the text, and how many lines it takes.
  const shownLines = `(() => {
    const shown = [...${node}.querySelectorAll('span, input')].find((el) => {
      const style = getComputedStyle(el);
      const text = el.tagName === 'INPUT' ? el.value : el.textContent;
      return text === ${JSON.stringify(LONG)} && style.opacity !== '0' && style.visibility !== 'hidden';
    });
    if (!shown || shown.tagName === 'INPUT') return 1;
    return Math.round(shown.getBoundingClientRect().height / parseFloat(getComputedStyle(shown).lineHeight));
  })()`;

  await waitForExpr(pageSend, `Boolean(${node})`, 'the shape');
  const before = await evalExpr(pageSend, shownLines);
  if (before < 2) throw new Error(`The long label should wrap before selecting: ${before} line(s)`);

  await evalExpr(pageSend, `(${STORE}.getState().setSelectedNodes([${JSON.stringify(id)}]), true)`);
  await waitForExpr(pageSend, `document.activeElement === ${input}`, 'the shape to take keys');
  await new Promise((r) => setTimeout(r, 200));
  const selected = await evalExpr(pageSend, shownLines);
  if (selected !== before) throw new Error(`Selecting should keep the wrapping: ${before} → ${selected} line(s)`);
  console.log(`  ✓ Selected (not editing), the label still wraps on ${selected} lines`);

  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', text: ' ', unmodifiedText: ' ' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space' });
  await new Promise((r) => setTimeout(r, 300));
  const caret = await evalExpr(pageSend, `(() => {
    const el = ${input};
    const style = getComputedStyle(el);
    return {
      value: el.value,
      start: el.selectionStart,
      scrollLeft: el.scrollLeft,
      maxScroll: el.scrollWidth - el.clientWidth,
      visible: style.opacity !== '0',
    };
  })()`);
  const atEnd = caret.value === `${LONG} ` && caret.start === caret.value.length;
  if (!atEnd || !caret.visible || caret.maxScroll <= 0 || caret.scrollLeft < caret.maxScroll - 1) {
    throw new Error(`After Space the caret should be at the end and scrolled into view: ${JSON.stringify(caret)}`);
  }
  console.log('  ✓ Space starts editing with the caret visible at the end');

  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await evalExpr(pageSend, `(${STORE}.getState().deleteNodes([${JSON.stringify(id)}]), true)`);
  console.log('  ✓ Step 74 passed');
}
