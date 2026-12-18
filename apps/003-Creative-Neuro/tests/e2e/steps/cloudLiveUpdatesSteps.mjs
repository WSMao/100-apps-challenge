/**
 * E2E Steps 170-174 (#331): a visible cloud project tab shows cloud changes by itself ("another device" is
 * simulated by editing the fake cloud's rows in localStorage; the tab never gains focus or is clicked).
 *  170  a newer cloud version appears within a few seconds and Undo is cleared
 *  171  nothing changed: the tab keeps its Undo history across several checks
 *  172  a hidden page makes no checks; becoming visible shows the change
 *  173  offline makes no checks; back online the change shows up
 *  174  unsynced edits meeting a newer cloud: conflict copy, both sides kept, no click needed
 */

import fs from 'node:fs';
import { makeTab } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const APP_READY = `${el('creative-neuro-app')}?.getAttribute('data-db-ready') === 'true' && !${el('sign-in-screen')}`;
const CLOUD_KEY = 'creative-neuro:fake-cloud';
const STORE = 'window.__CREATIVE_NEURO_STORE__';
/** Time allowed for something to happen within a few checks of the 5 s interval (a limit, not a wait). */
const A_FEW_CHECKS_MS = 12000;
const POLL_TICKS = 'window.__CREATIVE_NEURO_POLL_TICKS__ ?? 0';

export async function runStep170CloudLiveUpdates(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 170] A visible cloud tab shows a newer cloud version by itself (#331)...');
  const { evaluate, waitFor, click, sleep } = makeTab(pageSend);
  const syncStatus = `${el('cloud-sync-status')}?.dataset.syncStatus`;
  const setOffline = (offline) =>
    pageSend('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const undoDepth = () => evaluate(`${STORE}.temporal.getState().pastStates.length`);
  const projectName = () => evaluate(`${STORE}.getState().project.name`);
  const otherDeviceRenames = (id, name) =>
    evaluate(`(() => { const rows = JSON.parse(localStorage.getItem('${CLOUD_KEY}') ?? '[]'); const r = rows.find((x) => x.id === '${id}'); r.name = '${name}'; r.data.name = '${name}'; r.version += 1; localStorage.setItem('${CLOUD_KEY}', JSON.stringify(rows)); return r.version; })()`);
  const cloudRowsInfo = () =>
    evaluate(`JSON.parse(localStorage.getItem('${CLOUD_KEY}') ?? '[]').map((r) => ({ id: r.id, name: r.name, labels: Object.values(r.data.nodes).map((n) => n.data?.label) }))`);
  const setVisibility = (state) =>
    evaluate(`(Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => '${state}' }), document.dispatchEvent(new Event('visibilitychange')), true)`);

  /** Resolves once `count` more live checks have run (the e2e build counts them); that is the proof that "nothing happened" was checked. */
  const waitForChecks = async (count, label) => {
    const target = (await evaluate(POLL_TICKS)) + count;
    await waitFor(`(${POLL_TICKS}) >= ${target}`, `${count} live checks while ${label}`, (count + 2) * 5000);
  };

  await pageSend('Network.enable');
  await waitFor(APP_READY, 'the app to be ready');
  const originalUrl = await evaluate('location.href');

  await click('top-left-logo-btn');
  await waitFor(`Boolean(${el('menu-workspace-btn')})`, 'the logo menu');
  await click('menu-workspace-btn');
  await waitFor(`Boolean(${el('workspace-new-cloud-project')})`, 'the Workspace window');
  await click('workspace-new-cloud-project');
  await waitFor(`Boolean(${el('create-project-confirm-btn')})`, 'the New Cloud Project dialog');
  await click('create-project-confirm-btn');
  await waitFor(`${STORE}.getState().projectLocation.kind === 'cloud'`, 'the cloud project to open');
  const id = await evaluate(`${STORE}.getState().project.id`);
  await evaluate(`${STORE}.getState().addNode({ type: 'shape', position: { x: 20, y: 20 }, data: { label: 'E2E live base', layoutMode: 'manual' } })`);
  await waitFor(`JSON.parse(localStorage.getItem('${CLOUD_KEY}') ?? '[]').some((r) => r.id === '${id}' && Object.values(r.data.nodes).some((n) => n.data?.label === 'E2E live base'))`, 'the edit to reach the cloud');
  await waitFor(`${syncStatus} === 'synced'`, 'Synced after the edit');
  assert((await undoDepth()) > 0, 'The edit left Undo history');

  // 170: no focus event, no click: the periodic check brings the new version in.
  await otherDeviceRenames(id, 'E2E live renamed');
  await waitFor(`${STORE}.getState().project.name === 'E2E live renamed'`, 'the newer cloud version to appear by itself', A_FEW_CHECKS_MS);
  assert((await undoDepth()) === 0, 'Reloading the newer version clears Undo');
  assert(!(await evaluate(`Boolean(${el('conflict-notice')})`)), 'No conflict notice when nothing was edited locally');
  const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${screenshotsDir}/step170-live-update.png`, Buffer.from(shot.result.data, 'base64'));
  console.log('  ✓ The visible tab showed the other device’s change without a click, Undo cleared');

  console.log('\n[E2E Step 171] Nothing changed in the cloud: Undo is kept across checks (#331)...');
  await evaluate(`${STORE}.getState().addNode({ type: 'shape', position: { x: 60, y: 60 }, data: { label: 'E2E live second', layoutMode: 'manual' } })`);
  await waitFor(`JSON.parse(localStorage.getItem('${CLOUD_KEY}') ?? '[]').some((r) => r.id === '${id}' && Object.values(r.data.nodes).some((n) => n.data?.label === 'E2E live second'))`, 'the second edit to reach the cloud');
  await waitFor(`${syncStatus} === 'synced'`, 'Synced after the second edit');
  const depth = await undoDepth();
  assert(depth > 0, 'The second edit left Undo history');
  await waitForChecks(3, 'nothing changed');
  assert((await undoDepth()) === depth, 'Several checks with nothing new keep Undo');
  console.log('  ✓ No change, no reload');

  console.log('\n[E2E Step 172] A hidden page makes no checks (#331)...');
  await setVisibility('hidden');
  const ticksWhenHidden = await evaluate(POLL_TICKS);
  await otherDeviceRenames(id, 'E2E changed while hidden');
  // A hidden page has no timer, so no positive signal can arrive: wait one whole check interval and see that no check ran.
  await sleep(5500);
  assert((await evaluate(POLL_TICKS)) === ticksWhenHidden, 'A hidden page ran no live check', await evaluate(POLL_TICKS));
  assert((await projectName()) === 'E2E live renamed', 'A hidden page did not pick up the change', await projectName());
  await setVisibility('visible');
  await waitFor(`${STORE}.getState().project.name === 'E2E changed while hidden'`, 'the change to show once visible', A_FEW_CHECKS_MS);
  console.log('  ✓ Hidden: nothing checked; visible again: change shown');

  console.log('\n[E2E Step 173] Offline makes no checks, back online resumes (#331)...');
  await setOffline(true);
  await waitFor(`${syncStatus} === 'offline'`, 'the status to become Offline');
  await otherDeviceRenames(id, 'E2E changed while offline');
  await waitForChecks(2, 'offline');
  assert((await projectName()) === 'E2E changed while hidden', 'Offline did not pick up the change', await projectName());
  await setOffline(false);
  await waitFor(`${STORE}.getState().project.name === 'E2E changed while offline'`, 'the change to show after reconnecting', A_FEW_CHECKS_MS);
  console.log('  ✓ Offline: no change shown; online: shown within a few seconds');

  console.log('\n[E2E Step 174] Unsynced edits meet a newer cloud version, no click needed (#331)...');
  await setOffline(true);
  await waitFor(`${syncStatus} === 'offline'`, 'the status to become Offline');
  await evaluate(`${STORE}.getState().addNode({ type: 'shape', position: { x: 90, y: 90 }, data: { label: 'E2E live offline edit', layoutMode: 'manual' } })`);
  await waitFor(
    `new Promise((resolve) => { const r = indexedDB.open('CreativeNeuroDB'); r.onsuccess = () => { const g = r.result.transaction('cloudCache').objectStore('cloudCache').get('${id}'); g.onsuccess = () => { r.result.close(); const v = g.result; resolve(Boolean(v) && v.dirty === true && Object.values(v.record.nodes).some((n) => n.data?.label === 'E2E live offline edit')); }; }; })`,
    'the offline edit to be kept on this device, not yet synced',
  );
  await otherDeviceRenames(id, 'E2E changed under unsynced edits');
  await setOffline(false);
  await waitFor(`Boolean(${el('conflict-notice')})`, 'the conflict notice', A_FEW_CHECKS_MS + 5000);
  await waitFor(`${STORE}.getState().project.name === 'E2E changed under unsynced edits'`, 'the tab to show the cloud version');
  const rows = await cloudRowsInfo();
  const copy = rows.find((r) => r.id !== id && r.labels.includes('E2E live offline edit'));
  assert(copy && /Conflict copy|衝突副本/.test(copy.name), 'A conflict copy holds the unsynced edit', rows);
  const original = rows.find((r) => r.id === id);
  assert(original.name === 'E2E changed under unsynced edits' && !original.labels.includes('E2E live offline edit'), 'The original keeps the other device’s version', original);
  console.log('  ✓ Conflict copy made, both sides kept');

  await evaluate(`localStorage.removeItem('${CLOUD_KEY}')`);
  await pageSend('Page.navigate', { url: originalUrl });
  await waitFor(APP_READY, 'the app after returning to the original project');
}
