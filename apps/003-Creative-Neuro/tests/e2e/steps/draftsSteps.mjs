/**
 * E2E Step 63 (#139): draft area countdown and start-up purge of expired drafts, against the
 * real IndexedDB and real tabs.
 */

import path from 'node:path';
import fs from 'node:fs';

const DAY = 24 * 60 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(condition, message, detail) {
  if (!condition) {
    throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
  }
}

async function openTab(sendCdp, url) {
  const { result: { targetId } } = await sendCdp('Target.createTarget', { url: 'about:blank' });
  const { result: { sessionId } } = await sendCdp('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params = {}) => sendCdp(method, params, sessionId);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url });
  return { send, close: () => sendCdp('Target.closeTarget', { targetId }) };
}

async function evaluate(send, expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.result?.exceptionDetails) {
    throw new Error(res.result.exceptionDetails.exception?.description ?? res.result.exceptionDetails.text);
  }
  return res.result?.result?.value;
}

async function waitFor(send, expression, label, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await evaluate(send, expression).catch(() => false)) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

/** Raw IndexedDB access in the page, independent of the app's modules. */
const IDB = `{
  open: () => new Promise((res, rej) => { const r = indexedDB.open('CreativeNeuroDB'); r.onsuccess = () => res(r.result); r.onerror = rej; }),
  async get(store, key) { const db = await this.open(); return new Promise((res) => { const g = db.transaction(store).objectStore(store).get(key); g.onsuccess = () => { res(g.result); db.close(); }; }); },
  async put(store, value) { const db = await this.open(); return new Promise((res) => { const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(value); tx.oncomplete = () => { res(true); db.close(); }; }); },
}`;

const READY = `(() => { const s = window.__CREATIVE_NEURO_STORE__; const p = new URL(location.href).searchParams.get('project');
  return Boolean(s && p && s.getState().project.id === p); })()`;

export async function runStep63Drafts(sendCdp, pageSend, appFileUrl, screenshotsDir) {
  console.log('\n[E2E Step 63] Verifying the draft area and expired-draft purge (#139)...');
  const now = Date.now();

  // Three drafts written straight into IndexedDB, cloned from the main tab's current project.
  await evaluate(pageSend, `(async () => {
    const idb = ${IDB};
    const template = await idb.get('projects', window.__CREATIVE_NEURO_STORE__.getState().project.id);
    const make = (id, name, updatedAt) => ({ ...structuredClone(template), id, name, updatedAt, location: { kind: 'draft' } });
    await idb.put('projects', make('e2e-draft-expired', 'E2E expired draft', ${now - 8 * DAY}));
    await idb.put('projects', make('e2e-draft-expired-open', 'E2E expired but open', ${now - 9 * DAY}));
    await idb.put('projects', make('e2e-draft-fresh', 'E2E fresh draft', ${now}));
    // Drafts have been expiring on this device for a month (no first-run grace period).
    await idb.put('settings', { key: 'draftExpiryStartedAt', value: ${now - 30 * DAY} });
    await idb.put('assets', { id: 'e2e-asset-expired', projectId: 'e2e-draft-expired', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==', createdAt: ${now} });
    return true;
  })()`);

  // A tab editing the expired-but-open draft (opening it must not restart its countdown).
  const holder = await openTab(sendCdp, `${appFileUrl}?project=e2e-draft-expired-open`);
  await waitFor(holder.send, READY, 'the holder tab to open the expired draft');
  await sleep(800); // longer than the auto-save debounce
  const heldUpdatedAt = await evaluate(pageSend, `(async () => (await (${IDB}).get('projects', 'e2e-draft-expired-open')).updatedAt)()`);
  assert(heldUpdatedAt === now - 9 * DAY, 'Opening a draft must not restart its countdown', heldUpdatedAt);
  console.log('  ✓ Opening a draft keeps its last-edit time');

  // A fresh tab start-up purges expired drafts that no tab has open.
  const fresh = await openTab(sendCdp, appFileUrl);
  await waitFor(fresh.send, READY, 'the new tab to start');
  await waitFor(
    pageSend,
    `(async () => !(await (${IDB}).get('projects', 'e2e-draft-expired')))()`,
    'the expired draft to be purged'
  );
  const state = await evaluate(pageSend, `(async () => { const idb = ${IDB}; return {
    asset: Boolean(await idb.get('assets', 'e2e-asset-expired')),
    open: Boolean(await idb.get('projects', 'e2e-draft-expired-open')),
    fresh: Boolean(await idb.get('projects', 'e2e-draft-fresh')) }; })()`);
  assert(!state.asset && state.open && state.fresh, 'Purge must remove only the closed expired draft and its asset', state);
  console.log('  ✓ Start-up purged the expired draft and its asset; kept the open and fresh drafts');
  await fresh.close();
  await holder.close();

  // The Workspace window lists drafts with their countdown.
  await evaluate(pageSend, `document.querySelector('[data-testid="top-left-logo-btn"]').click()`);
  await waitFor(pageSend, `Boolean(document.querySelector('[data-testid="menu-workspace-btn"]'))`, 'the logo menu');
  await evaluate(pageSend, `document.querySelector('[data-testid="menu-workspace-btn"]').click()`);
  await waitFor(pageSend, `Boolean(document.querySelector('[data-testid="draft-item-e2e-draft-fresh"]'))`, 'the draft area');
  const countdown = await evaluate(pageSend, `document.querySelector('[data-testid="draft-item-e2e-draft-fresh-countdown"]').textContent`);
  assert(countdown === 'Deletes in 7 days', 'A fresh draft should show 7 days left', countdown);
  console.log(`  ✓ Draft area shows the countdown ("${countdown}")`);

  // The draft that was open in the holder tab counts down from when that tab closed, not from its
  // last edit nine days ago.
  await waitFor(pageSend, `Boolean(document.querySelector('[data-testid="draft-item-e2e-draft-expired-open-countdown"]'))`, 'the closed draft');
  const afterClose = await evaluate(pageSend, `document.querySelector('[data-testid="draft-item-e2e-draft-expired-open-countdown"]').textContent`);
  assert(afterClose === 'Deletes in 7 days', 'A draft closed just now should count down from its close', afterClose);
  console.log('  ✓ A draft left open for days counts down from when its tab closed');

  await sleep(200);
  const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
  const file = path.join(screenshotsDir, '63_draft_area.png');
  fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
  console.log(`  ✓ Captured draft area screenshot: ${file}`);

  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await evaluate(pageSend, `(() => { const m = document.querySelector('[data-testid="workspace-projects-modal"]'); if (m) m.parentElement.click(); return true; })()`);
  console.log('  ✓ Step 63 passed');
}
