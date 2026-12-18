/**
 * E2E Steps 150-154 (#325): the cloud has a newer version of the open project ("another device" is
 * simulated by editing the fake cloud's rows in localStorage).
 *  150  no local edits: gaining focus reloads the newer version and clears Undo
 *  151  nothing changed: gaining focus reloads nothing, Undo is kept
 *  152  offline edits meet a newer cloud on reconnect: notice, the tab shows the cloud version
 *  153  the notice opens the conflict copy, which holds the offline edit; the original keeps the cloud edit
 *  154  nothing is left unsynced (no close-tab warning)
 */

import fs from 'node:fs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const APP_READY = `${el('creative-neuro-app')}?.getAttribute('data-db-ready') === 'true' && !${el('sign-in-screen')}`;
const CLOUD_KEY = 'creative-neuro:fake-cloud';
const STORE = 'window.__CREATIVE_NEURO_STORE__';

export async function runStep150CloudConflict(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 150] Verifying a newer cloud version: reload when unedited (#325)...');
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
  const undoDepth = () => evaluate(`${STORE}.temporal.getState().pastStates.length`);
  const projectName = () => evaluate(`${STORE}.getState().project.name`);
  /** "Another device" changes the cloud row: new name, version raised like the database does. */
  const otherDeviceRenames = (id, name) =>
    evaluate(`(() => { const rows = JSON.parse(localStorage.getItem('${CLOUD_KEY}') ?? '[]'); const r = rows.find((x) => x.id === '${id}'); r.name = '${name}'; r.data.name = '${name}'; r.version += 1; localStorage.setItem('${CLOUD_KEY}', JSON.stringify(rows)); return r.version; })()`);
  const cloudRowsInfo = () =>
    evaluate(`JSON.parse(localStorage.getItem('${CLOUD_KEY}') ?? '[]').map((r) => ({ id: r.id, name: r.name, labels: Object.values(r.data.nodes).map((n) => n.data?.label) }))`);
  const focusTab = () => evaluate(`(window.dispatchEvent(new Event('focus')), true)`);
  const warns = () => evaluate(`(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()`);

  await pageSend('Network.enable');
  await waitFor(APP_READY, 'the app to be ready');
  const originalUrl = await evaluate('location.href');

  // A new cloud project with one edit (so Undo has history).
  await click('top-left-logo-btn');
  await waitFor(`Boolean(${el('menu-workspace-btn')})`, 'the logo menu');
  await click('menu-workspace-btn');
  await waitFor(`Boolean(${el('workspace-new-cloud-project')})`, 'the Workspace window');
  await click('workspace-new-cloud-project');
  await waitFor(`Boolean(${el('create-project-confirm-btn')})`, 'the New Cloud Project dialog');
  await click('create-project-confirm-btn');
  await waitFor(`${STORE}.getState().projectLocation.kind === 'cloud'`, 'the cloud project to open');
  const id = await evaluate(`${STORE}.getState().project.id`);
  await evaluate(`${STORE}.getState().addNode({ type: 'shape', position: { x: 20, y: 20 }, data: { label: 'E2E conflict base', layoutMode: 'manual' } })`);
  await waitFor(`${syncStatus} === 'synced'`, 'the status to become Synced');
  await sleep(800); // the debounced save has run and uploaded
  await waitFor(`${syncStatus} === 'synced'`, 'Synced after the edit');
  assert((await undoDepth()) > 0, 'The edit left Undo history');

  // 150: another device renames the project; this tab has no unsynced edits -> focus reloads it.
  await otherDeviceRenames(id, 'E2E renamed elsewhere');
  await focusTab();
  await waitFor(`${STORE}.getState().project.name === 'E2E renamed elsewhere'`, 'the newer cloud version to load on focus');
  assert((await undoDepth()) === 0, 'Reloading the newer version clears Undo');
  assert(!(await evaluate(`Boolean(${el('conflict-notice')})`)), 'No conflict notice when nothing was edited locally');
  console.log('  ✓ No local edits: focus reloads the newer cloud version and clears Undo');

  console.log('\n[E2E Step 151] Cloud unchanged: focus keeps Undo (#325)...');
  await evaluate(`${STORE}.getState().addNode({ type: 'shape', position: { x: 60, y: 60 }, data: { label: 'E2E conflict second', layoutMode: 'manual' } })`);
  await sleep(800);
  await waitFor(`${syncStatus} === 'synced'`, 'Synced after the second edit');
  const depth = await undoDepth();
  assert(depth > 0, 'The second edit left Undo history');
  await focusTab();
  await sleep(500);
  assert((await undoDepth()) === depth, 'Gaining focus with nothing new in the cloud keeps Undo');
  console.log('  ✓ Nothing changed: no reload, Undo kept');

  console.log('\n[E2E Step 152] Offline edits meet a newer cloud on reconnect (#325)...');
  await setOffline(true);
  await waitFor(`${syncStatus} === 'offline'`, 'the status to become Offline');
  await evaluate(`${STORE}.getState().addNode({ type: 'shape', position: { x: 90, y: 90 }, data: { label: 'E2E my offline edit', layoutMode: 'manual' } })`);
  await sleep(900); // saved into the browser cache
  await otherDeviceRenames(id, 'E2E renamed again');
  await setOffline(false);
  await waitFor(`Boolean(${el('conflict-notice')})`, 'the conflict notice', 15000);
  await waitFor(`${STORE}.getState().project.name === 'E2E renamed again'`, 'the tab to show the cloud version');
  const labelsNow = await evaluate(`Object.values(${STORE}.getState().nodes).map((n) => n.data?.label)`);
  assert(!labelsNow.includes('E2E my offline edit'), 'The tab shows the cloud version, not the offline edit', labelsNow);
  assert((await undoDepth()) === 0, 'Undo is cleared after the conflict');
  const rows = await cloudRowsInfo();
  const copy = rows.find((r) => r.id !== id && r.labels.includes('E2E my offline edit'));
  assert(copy && /Conflict copy|衝突副本/.test(copy.name), 'A conflict copy with the offline edit exists in the cloud', rows);
  const original = rows.find((r) => r.id === id);
  assert(original.name === 'E2E renamed again' && !original.labels.includes('E2E my offline edit'), 'The original keeps the other device’s edit only', original);
  const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${screenshotsDir}/step152-conflict-notice.png`, Buffer.from(shot.result.data, 'base64'));
  console.log('  ✓ A conflict copy holds the offline edit, the original shows the cloud version, the user is told');

  console.log('\n[E2E Step 153] Opening the conflict copy from the notice (#325)...');
  await click('conflict-notice-open');
  await waitFor(`${STORE}.getState().project.id === '${copy.id}'`, 'the conflict copy to open');
  const copyLabels = await evaluate(`Object.values(${STORE}.getState().nodes).map((n) => n.data?.label)`);
  assert(copyLabels.includes('E2E my offline edit') && copyLabels.includes('E2E conflict base'), 'The copy has the local content', copyLabels);
  assert((await evaluate(`${STORE}.getState().projectLocation.kind`)) === 'cloud', 'The conflict copy is a cloud project');
  assert(!(await evaluate(`Boolean(${el('conflict-notice')})`)), 'The notice closes once the copy is opened');
  console.log('  ✓ The notice opens the conflict copy with the offline edit');

  console.log('\n[E2E Step 154] Nothing is left unsynced after resolving (#325)...');
  await waitFor(`${syncStatus} === 'synced'`, 'the conflict copy to be Synced');
  assert(!(await warns()), 'Closing the tab does not warn once the conflict is resolved');
  console.log('  ✓ Resolved: no unsynced edits, no close-tab warning');

  await evaluate(`localStorage.removeItem('${CLOUD_KEY}')`);
  await pageSend('Page.navigate', { url: originalUrl });
  await waitFor(APP_READY, 'the app after returning to the original project');
}
