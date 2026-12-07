/**
 * Real-Chrome CDP E2E: Floating Action Bar must not cover an object's own handles / caption (issue #96).
 * Real CDP mouse input only (rules.md 9.1, no JS .click() / dispatchEvent):
 *  a. Image with its Caption on top + selected: double-clicking the Caption opens the caption editor
 *     (the hit-test at the caption is the Caption, not the FAB's Caption button).
 *  b. Line selected with the FAB visible: the rotate handle (and both endpoints) win the hit-test at every
 *     rotation, and a real drag on the rotate handle changes the Line's rotation.
 */
import { sleep, evalExpr, dblClickAt, dragMouse } from './cdpHelpers.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function assert(cond, message, detail) {
  if (!cond) throw new Error(`${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
}

const rectOf = (pageSend, selector) =>
  evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
        x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
  );

/** testid of the element that actually receives a real click at (x, y), plus its closest testid ancestor. */
const hitTestId = (pageSend, x, y) =>
  evalExpr(
    pageSend,
    `(() => { const el = document.elementFromPoint(${x}, ${y}); const t = el && el.closest('[data-testid]');
      return t ? t.getAttribute('data-testid') : null; })()`
  );

async function freshPage(pageSend, name) {
  await evalExpr(
    pageSend,
    `(() => { const s = ${STORE}.getState(); const pid = s.addPage(${JSON.stringify(name)}); s.setActivePage(pid);
      s.setViewport(pid, { x: 0, y: 0, zoom: 1 }); s.setSelectedNodes([]); s.setSelectedEdges([]); s.setToolMode('select'); })()`
  );
  await sleep(250);
}

export async function runStep41FabClearance(pageSend) {
  console.log('\n[E2E Step 41] Verifying the Floating Action Bar never covers an object\'s own handles / caption (#96)...');

  // a. Image caption on top
  await freshPage(pageSend, 'Step41-image');
  const imgId = await evalExpr(
    pageSend,
    `(() => { const s = ${STORE}.getState();
      const id = s.addNode({ type: 'image', position: { x: 400, y: 260 }, width: 240, height: 160,
        data: { label: 'cap.png', src: ${JSON.stringify(PNG)}, caption: 'Top caption', captionPosition: 'top' } });
      s.setSelectedNodes([id]); return id; })()`
  );
  await sleep(350);
  const fab = await rectOf(pageSend, `[data-testid='node-floating-action-bar']`);
  const cap = await rectOf(pageSend, `[data-testid='image-caption-${imgId}']`);
  assert(fab && cap, 'FAB and caption must both be rendered', { fab, cap });
  assert(fab.bottom <= cap.top + 0.5 || fab.top >= cap.bottom - 0.5, 'FAB must not overlap the top Caption', { fab, cap });
  const capHit = await hitTestId(pageSend, cap.x, cap.y);
  assert(capHit === `image-caption-${imgId}`, 'a click on the Caption must reach the Caption, not the FAB', capHit);
  await dblClickAt(pageSend, cap.x, cap.y);
  await sleep(250);
  const input = await rectOf(pageSend, `[data-testid='image-caption-input-${imgId}']`);
  assert(input, 'real double-click on a top Caption (Image selected) must open the caption editor');
  await evalExpr(pageSend, `(() => { document.activeElement && document.activeElement.blur(); })()`);
  await sleep(150);
  console.log('  ✓ Image with Caption on top + selected: FAB clears the Caption and a real double-click opens the editor');

  // b. Line rotate handle under the FAB
  await freshPage(pageSend, 'Step41-line');
  const lineId = await evalExpr(
    pageSend,
    `(() => { const s = ${STORE}.getState();
      const id = s.addNode({ type: 'line', position: { x: 500, y: 320 }, width: 160, height: 32, data: { label: '' } });
      s.setSelectedNodes([id]); return id; })()`
  );
  await sleep(350);
  for (const rotation of [0, 45, 90, 180, 270]) {
    await evalExpr(pageSend, `${STORE}.getState().updateNodeData(${JSON.stringify(lineId)}, { rotation: ${rotation} })`);
    await sleep(250);
    const fabRect = await rectOf(pageSend, `[data-testid='node-floating-action-bar']`);
    assert(fabRect && fabRect.width > 0, `FAB must stay visible for the selected Line at ${rotation} deg`, fabRect);
    for (const handle of ['line-handle-rotate', 'line-handle-start', 'line-handle-end']) {
      const r = await rectOf(pageSend, `[data-testid='${handle}']`);
      assert(r, `${handle} must render at ${rotation} deg`);
      const hit = await hitTestId(pageSend, r.x, r.y);
      assert(hit === handle, `${handle} must win the hit-test (not the FAB) at ${rotation} deg`, { hit, fabRect, r });
    }
  }
  await evalExpr(pageSend, `${STORE}.getState().updateNodeData(${JSON.stringify(lineId)}, { rotation: 0 })`);
  await sleep(250);
  const handle = await rectOf(pageSend, `[data-testid='line-handle-rotate']`);
  const lineBox = await rectOf(pageSend, `[data-testid='line-node-${lineId}']`);
  assert(handle && lineBox, 'rotate handle and Line box must render');
  const readRotation = () =>
    evalExpr(pageSend, `${STORE}.getState().nodes[${JSON.stringify(lineId)}].data.rotation ?? 0`);
  const before = await readRotation();
  // Drag the handle to the right of the Line centre (about +90 deg from straight up).
  await dragMouse(pageSend, {
    startX: handle.x,
    startY: handle.y,
    endX: lineBox.x + 140,
    endY: lineBox.y,
    steps: 12,
  });
  await sleep(250);
  const after = await readRotation();
  assert(Math.abs(after - before) >= 30, 'a real drag on the rotate handle (FAB visible) must change the Line rotation', { before, after });
  const fabAfter = await rectOf(pageSend, `[data-testid='node-floating-action-bar']`);
  assert(fabAfter && fabAfter.width > 0, 'FAB stays visible after rotating');
  console.log(`  ✓ Line rotate handle grabbable with the FAB visible (rotation ${before} -> ${after})`);
}
