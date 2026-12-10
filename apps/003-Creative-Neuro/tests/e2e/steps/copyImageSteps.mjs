/**
 * E2E Step 71 (#176): ⌘C on one image node puts the image itself (image/png) on the real system
 * clipboard next to the node payload; after its stored image is gone, ⌘V restores it from the
 * clipboard instead of pasting a broken image.
 */

import { sleep, evalExpr, pressModKey } from './cdpHelpers.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const CUSTOM_MIME = 'web application/x-creative-neuro-nodes+json';
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

async function waitFor(pageSend, expression, label, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await evalExpr(pageSend, expression).catch(() => false)) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

const settle = (pageSend) =>
  evalExpr(pageSend, `(async () => { await window.__CREATIVE_NEURO_CLIPBOARD_IDLE__(); return true; })()`);

/** Raw IndexedDB access to the assets store, independent of the app's modules. */
const assets = (op, value) => `new Promise((res, rej) => {
  const r = indexedDB.open('CreativeNeuroDB');
  r.onerror = rej;
  r.onsuccess = () => {
    const db = r.result;
    const tx = db.transaction('assets', ${op === 'get' ? "'readonly'" : "'readwrite'"});
    const req = tx.objectStore('assets').${op}(${JSON.stringify(value)});
    tx.oncomplete = () => { res(req.result ?? null); db.close(); };
    tx.onerror = rej;
  };
})`;

export async function runStep71CopyImage(pageSend) {
  console.log('\n[E2E Step 71] Verifying that copying an image node copies the image itself (#176)...');

  const projectId = await evalExpr(pageSend, `${STORE}.getState().project.id`);
  const assetId = `asset-e2e-copy-${Date.now()}`;
  await evalExpr(
    pageSend,
    assets('put', { id: assetId, projectId, mimeType: 'image/png', dataUrl: `data:image/png;base64,${PNG_BASE64}`, createdAt: Date.now() })
  );
  const nodeId = await evalExpr(
    pageSend,
    `(() => {
      const id = ${STORE}.getState().addNode({ type: 'image', position: { x: 300, y: 300 }, width: 120, height: 90, data: { label: 'e2e-photo', assetId: ${JSON.stringify(assetId)} } });
      ${STORE}.getState().setSelectedNodes([id]);
      return id;
    })()`
  );
  await sleep(200);
  await pressModKey(pageSend, 'c', 67);
  await settle(pageSend);

  const copied = await evalExpr(
    pageSend,
    `(async () => {
      const [item] = await navigator.clipboard.read();
      const image = item.types.includes('image/png') ? await item.getType('image/png') : null;
      return { types: item.types, imageBytes: image ? image.size : 0 };
    })()`
  );
  assert(copied.types.includes('image/png') && copied.types.includes(CUSTOM_MIME) && copied.imageBytes > 0, 'The clipboard holds the image and the node payload', copied);
  console.log(`  ✓ ⌘C on an image node puts the image (image/png, ${copied.imageBytes} bytes) and the node on the clipboard`);

  // The node and its stored image are gone (e.g. cleaned up in a later session); ⌘V restores it.
  await evalExpr(pageSend, `(${STORE}.getState().deleteNodes([${JSON.stringify(nodeId)}]), true)`);
  await evalExpr(pageSend, assets('delete', assetId));
  const before = await evalExpr(pageSend, `Object.keys(${STORE}.getState().nodes)`);
  await pressModKey(pageSend, 'v', 86);
  await settle(pageSend);
  await waitFor(
    pageSend,
    `Object.values(${STORE}.getState().nodes).some((n) => n.type === 'image' && n.data.label === 'e2e-photo' && !${JSON.stringify(before)}.includes(n.id))`,
    'the pasted image node'
  );
  const pasted = await evalExpr(
    pageSend,
    `Object.values(${STORE}.getState().nodes).find((n) => n.type === 'image' && n.data.label === 'e2e-photo' && !${JSON.stringify(before)}.includes(n.id)).data.assetId`
  );
  assert(pasted && pasted !== assetId, 'The pasted node points at a restored image', pasted);
  await waitFor(pageSend, `${assets('get', pasted)}.then(Boolean)`, 'the restored image in IndexedDB');
  console.log('  ✓ ⌘V restores the image from the clipboard when its stored image is gone');

  await evalExpr(pageSend, `(${STORE}.getState().undo(), true)`);
  console.log('  ✓ Step 71 passed');
}
