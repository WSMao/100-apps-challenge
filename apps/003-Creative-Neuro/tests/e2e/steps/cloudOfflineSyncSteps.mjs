/**
 * E2E Steps 135-136 (#323): a cloud project keeps working offline. The browser is put offline with
 * the DevTools network emulation (navigator.onLine turns false). Edit offline -> the edit is in the
 * browser cache but not in the (fake) cloud, status Offline -> reload while offline: the project opens
 * from the cache with the edit -> closing the tab warns -> back online: it uploads by itself and the
 * status becomes Synced, and the warning is gone. A File/draft project shows no sync status.
 */

import fs from 'node:fs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const APP_READY = `${el('creative-neuro-app')}?.getAttribute('data-db-ready') === 'true' && !${el('sign-in-screen')}`;
const CLOUD_KEY = 'creative-neuro:fake-cloud';
const cloudRows = `JSON.parse(localStorage.getItem('${CLOUD_KEY}') ?? '[]')`;
const hasLabel = (rowsExpr, id, label) =>
  `${rowsExpr}.some((r) => r.id === '${id}' && Object.values(r.data.nodes).some((n) => n.data?.label === '${label}'))`;

export async function runStep135CloudOfflineSync(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 135] Verifying cloud projects offline and the sync status (#323)...');
  const evaluate = async (expression) => {
    const res = await pageSend('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (res.result?.exceptionDetails) {
      throw new Error(res.result.exceptionDetails.exception?.description ?? res.result.exceptionDetails.text);
    }
    return res.result?.result?.value;
  };
  const waitFor = async (expression, label, timeoutMs = 10000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await evaluate(expression).catch(() => false)) return;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for ${label}`);
  };
  const click = (testId) => evaluate(`(${el(testId)}.click(), true)`);
  const syncStatus = `${el('cloud-sync-status')}?.dataset.syncStatus`;
  const setOffline = (offline) =>
    pageSend('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const cacheEntry = (id) =>
    evaluate(`new Promise((resolve) => { const r = indexedDB.open('CreativeNeuroDB'); r.onsuccess = () => { const g = r.result.transaction('cloudCache').objectStore('cloudCache').get('${id}'); g.onsuccess = () => { r.result.close(); const v = g.result; resolve(v ? { dirty: v.dirty, labels: Object.values(v.record.nodes).map((n) => n.data?.label) } : null); }; }; })`);

  await pageSend('Network.enable');
  await waitFor(APP_READY, 'the app to be ready');
  const originalUrl = await evaluate('location.href');
  await evaluate(`localStorage.removeItem('${CLOUD_KEY}')`);
  // The cloud was just emptied, so cached copies of earlier steps' projects would be held as orphaned
  // local edits (ADR-0010) and keep the close-tab warning on: start from an empty cache too.
  await evaluate(`new Promise((resolve) => { const r = indexedDB.open('CreativeNeuroDB'); r.onsuccess = () => { const t = r.result.transaction('cloudCache', 'readwrite'); t.objectStore('cloudCache').clear(); t.oncomplete = () => { r.result.close(); resolve(true); }; }; })`);
  await pageSend('Page.navigate', { url: originalUrl });
  await waitFor(APP_READY, 'the app after resetting the cache');

  // A draft shows no sync status; a new cloud project does, and it is Synced.
  assert(!(await evaluate(`Boolean(${el('cloud-sync-status')})`)), 'A draft or file project shows no sync status');
  await click('top-left-logo-btn');
  await waitFor(`Boolean(${el('menu-workspace-btn')})`, 'the logo menu');
  await click('menu-workspace-btn');
  await waitFor(`Boolean(${el('workspace-new-cloud-project')})`, 'the Workspace window');
  await click('workspace-new-cloud-project');
  await waitFor(`Boolean(${el('create-project-confirm-btn')})`, 'the New Cloud Project dialog');
  await click('create-project-confirm-btn');
  await waitFor(`window.__CREATIVE_NEURO_STORE__.getState().projectLocation.kind === 'cloud'`, 'the cloud project to open');
  const id = await evaluate('window.__CREATIVE_NEURO_STORE__.getState().project.id');
  await waitFor(`${syncStatus} === 'synced'`, 'the status to become Synced');
  console.log('  ✓ A cloud project shows Synced; a draft shows no sync status');

  // Offline: the edit does not fail, it is cached in IndexedDB but not in the cloud; status Offline.
  await setOffline(true);
  await waitFor(`${syncStatus} === 'offline'`, 'the status to become Offline');
  await evaluate(`window.__CREATIVE_NEURO_STORE__.getState().addNode({ type: 'shape', position: { x: 20, y: 20 }, data: { label: 'E2E offline marker', layoutMode: 'manual' } })`);
  for (let i = 0; i < 50; i++) {
    const entry = await cacheEntry(id);
    if (entry?.labels.includes('E2E offline marker')) break;
    await sleep(100);
  }
  const offlineEntry = await cacheEntry(id);
  assert(offlineEntry?.labels.includes('E2E offline marker') && offlineEntry.dirty, 'The offline edit is in the browser cache, marked as not uploaded', offlineEntry);
  assert(!(await evaluate(hasLabel(cloudRows, id, 'E2E offline marker'))), 'The offline edit is not in the cloud yet');
  assert((await evaluate(syncStatus)) === 'offline', 'The status says Offline');
  const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${screenshotsDir}/step135-cloud-offline.png`, Buffer.from(shot.result.data, 'base64'));
  console.log('  ✓ Editing offline works: the edit is cached locally and the status is Offline');

  // Closing the tab warns while edits are not uploaded.
  const warns = () => evaluate(`(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()`);
  assert(await warns(), 'Closing the tab warns while edits are not uploaded');
  console.log('  ✓ Closing the tab warns that edits are not uploaded yet');

  // Reload while offline: the cloud project opens from the cache with the edit.
  const cloudUrl = await evaluate('location.href');
  await pageSend('Page.navigate', { url: cloudUrl });
  await waitFor(APP_READY, 'the app after an offline reload');
  const reopened = await evaluate(`(() => { const s = window.__CREATIVE_NEURO_STORE__.getState(); return { id: s.project.id, kind: s.projectLocation.kind, labels: Object.values(s.nodes).map((n) => n.data?.label) }; })()`);
  assert(reopened.id === id && reopened.kind === 'cloud' && reopened.labels.includes('E2E offline marker'), 'Offline, the cloud project opens from the cache with the edit', reopened);
  assert((await evaluate(syncStatus)) === 'offline', 'Still Offline after the reload');
  console.log('  ✓ After a reload while offline the project opens from the cache with the edit');

  // Back online: the edit uploads by itself.
  await setOffline(false);
  await waitFor(hasLabel(cloudRows, id, 'E2E offline marker'), 'the offline edit to reach the cloud', 15000);
  await waitFor(`${syncStatus} === 'synced'`, 'the status to become Synced again');
  const syncedEntry = await cacheEntry(id);
  assert(syncedEntry && !syncedEntry.dirty, 'The cache no longer has edits waiting', syncedEntry);
  console.log('  ✓ Back online the edit uploads by itself and the status is Synced');

  console.log('\n[E2E Step 136] No more warning once everything is uploaded (#323)...');
  assert(!(await warns()), 'Closing the tab no longer warns after the upload');
  console.log('  ✓ No warning after the upload');

  // Leave the main tab as it was for the steps that follow (the cloud project stays; that is harmless).
  await evaluate(`localStorage.removeItem('${CLOUD_KEY}')`);
  await pageSend('Page.navigate', { url: originalUrl });
  await waitFor(APP_READY, 'the app after returning to the original project');
}
