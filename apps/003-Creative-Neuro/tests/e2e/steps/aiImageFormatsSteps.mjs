/**
 * E2E Step 101 (#309, spec #253): Image to graphic accepts SVG. In Chrome, a stored SVG Image is drawn to a PNG on this
 * device before the (fake) recognizer sees it: the request is image/png, a real PNG whose long side is 1600 and whose shape
 * follows the SVG's viewBox. An SVG that cannot be drawn fails with the clear message and the project does not change.
 * (JPEG, PNG and WebP pass through unchanged; that is covered by the unit tests, which need no browser.)
 */
import { clickAt, evalExpr, sleep, waitForExpr } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;

const FAKE_RECOGNIZER = `{
  requests: [],
  async recognize(request) {
    const bytes = Uint8Array.from(atob(request.image.base64), (c) => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    this.requests.push({ target: request.target, mimeType: request.image.mimeType, signature: Array.from(bytes.slice(0, 8)), width: view.getUint32(16), height: view.getUint32(20) });
    return { kind: 'diagram', direction: 'LR', nodes: [{ id: 'a', text: 'A', shape: 'rectangle' }, { id: 'b', text: 'B', shape: 'rectangle' }], edges: [{ from: 'a', to: 'b', directed: true }], groups: [] };
  },
}`;

const putAsset = (asset) => `new Promise((res, rej) => {
  const r = indexedDB.open('CreativeNeuroDB');
  r.onerror = rej;
  r.onsuccess = () => {
    const db = r.result;
    const tx = db.transaction('assets', 'readwrite');
    tx.objectStore('assets').put(${JSON.stringify(asset)});
    tx.oncomplete = () => { res(true); db.close(); };
    tx.onerror = rej;
  };
})`;

async function clickTestId(pageSend, testId) {
  const box = await evalExpr(pageSend, `(() => { const r = ${el(testId)}?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
  assert(box, `"${testId}" is on screen`);
  await clickAt(pageSend, box.x, box.y);
}

async function chooseDiagram(pageSend, id) {
  const box = await evalExpr(pageSend, `(() => { const r = ${el(`image-node-${id}`)}?.getBoundingClientRect(); return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  assert(box, 'The Image is on screen');
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'right', clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'right', clickCount: 1 });
  await waitForExpr(pageSend, `Boolean(${el('context-convert-image')})`, 'the "Image to graphic" menu entry');
  await clickTestId(pageSend, 'context-convert-image');
  await waitForExpr(pageSend, `Boolean(${el('context-convert-image-diagram')})`, 'the Diagram submenu item');
  await clickTestId(pageSend, 'context-convert-image-diagram');
}

export async function runStep101AiImageFormats(pageSend) {
  console.log('\n[E2E Step 101] Verifying Image to graphic with SVG: drawn to PNG first, clear error when it cannot be (#309)...');
  await evalExpr(pageSend, `(() => {
    const s = ${STORE}.getState();
    s.setActivePage(s.addPage('AI convert SVG E2E'));
    s.setSelectedNodes([]);
    window.__e2eRecognizer = ${FAKE_RECOGNIZER};
    window.__CREATIVE_NEURO_AI__.setRecognizer(window.__e2eRecognizer);
    return true;
  })()`);
  await sleep(200);
  const projectId = await evalExpr(pageSend, `${STORE}.getState().project.id`);
  const stamp = Date.now();
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100" fill="#4f46e5"/><text x="20" y="60" fill="white">Hi</text></svg>';
  const addImage = async (assetId, mimeType, text, x) => {
    await evalExpr(pageSend, putAsset({ id: assetId, projectId, mimeType, dataUrl: `data:${mimeType};base64,${btoa(text)}`, createdAt: Date.now() }));
    return evalExpr(pageSend, `${STORE}.getState().addNode({ type: 'image', position: { x: ${x}, y: 200 }, width: 240, height: 120, data: { assetId: ${JSON.stringify(assetId)}, naturalWidth: 200, naturalHeight: 100 } })`);
  };

  // 1. A good SVG (stored with the wrong mime type, as an .svg picked with an empty type is) reaches the recognizer as PNG.
  const good = await addImage(`asset-e2e-svg-${stamp}`, 'image/png', svg, 200);
  await waitForExpr(pageSend, `Boolean(${el(`image-node-${good}`)})`, 'the SVG Image on screen');
  await chooseDiagram(pageSend, good);
  await waitForExpr(pageSend, `Boolean(${el(`convert-image-done-${good}`)})`, 'the converted badge for the SVG');
  const asked = await evalExpr(pageSend, 'window.__e2eRecognizer.requests');
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  assert(asked.length === 1 && asked[0].mimeType === 'image/png' && JSON.stringify(asked[0].signature) === JSON.stringify(png), 'The recognizer gets a PNG', asked);
  assert(asked[0].width === 1600 && asked[0].height === 800, 'The PNG is 1600x800 (long side 1600, viewBox shape)', asked[0]);
  console.log('  ✓ An SVG Image is drawn to a 1600x800 PNG on this device and sent as image/png');

  // 2. An SVG that cannot be drawn: clear error, no recognizer call, project unchanged.
  const bad = await addImage(`asset-e2e-badsvg-${stamp}`, 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect', 520);
  await waitForExpr(pageSend, `Boolean(${el(`image-node-${bad}`)})`, 'the broken SVG Image on screen');
  const before = await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); return { undo: ${STORE}.temporal.getState().pastStates.length, ids: s.pages[s.activePageId].nodeIds }; })()`);
  await chooseDiagram(pageSend, bad);
  await waitForExpr(pageSend, `Boolean(${el(`convert-image-error-${bad}`)})`, 'the failure message');
  const text = await evalExpr(pageSend, `${el(`convert-image-error-${bad}`)}.textContent`);
  const after = await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); return { undo: ${STORE}.temporal.getState().pastStates.length, ids: s.pages[s.activePageId].nodeIds }; })()`);
  const requests = await evalExpr(pageSend, 'window.__e2eRecognizer.requests.length');
  assert(/SVG/.test(text), 'The message names the SVG problem', text);
  assert(requests === 1, 'Nothing was sent for the broken SVG', requests);
  assert(JSON.stringify(before) === JSON.stringify(after), 'The project is unchanged', { before, after });
  console.log('  ✓ An SVG that cannot be drawn fails with a clear message, sends nothing and leaves the canvas as it was');

  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setRecognizer(null), delete window.__e2eRecognizer, true)`);
}
