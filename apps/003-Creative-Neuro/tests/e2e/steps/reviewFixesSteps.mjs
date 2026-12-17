/**
 * E2E Steps 160-164 (#275 review fixes), with the fake sign-in and fake cloud of the E2E build.
 *  160 a cloud project deleted on another device: the tab says so and opens another project
 *  161 nothing recreates it: later edits never bring the row back, and a tombstone is kept
 *  162 signing out with unsynced edits asks first; declining keeps the session and the edits
 *  163 confirmed: signed out, this account's cloud cache is gone, local projects stay
 *  164 a reload never shows a blank page: the boot loading screen is on screen until the app mounts
 */
import fs from 'node:fs';
import { clickAt, evalExpr, waitForExpr } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const APP_READY = `${el('creative-neuro-app')}?.getAttribute('data-db-ready') === 'true' && !${el('sign-in-screen')}`;
const SIGN_IN_SHOWN = `Boolean(${el('sign-in-screen')}) && !${el('creative-neuro-app')}`;
const ROWS_KEY = 'creative-neuro:fake-cloud';
const idbAll = (store) =>
  `new Promise((res) => { const r = indexedDB.open('CreativeNeuroDB'); r.onsuccess = () => { const g = r.result.transaction('${store}').objectStore('${store}').getAll(); g.onsuccess = () => { r.result.close(); res(g.result); }; }; })`;

export async function runStep160ReviewFixes(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 160-164] Verifying the review fixes: deleted elsewhere, sign-out, loading screen (#275)...');
  const waitFor = (expression, label, timeoutMs) => waitForExpr(pageSend, expression, label, timeoutMs);
  const click = (testId) => evalExpr(pageSend, `(${el(testId)}.click(), true)`);
  const openWorkspace = async () => {
    await waitFor(`Boolean(${el('top-left-logo-btn')})`, 'the logo button');
    await click('top-left-logo-btn');
    await waitFor(`Boolean(${el('menu-workspace-btn')})`, 'the logo menu');
    await click('menu-workspace-btn');
    await waitFor(`Boolean(${el('workspace-projects-modal')})`, 'the Workspace window');
  };
  const newCloudProject = async () => {
    await openWorkspace();
    await click('workspace-new-cloud-project');
    await waitFor(`Boolean(${el('new-project-modal')})`, 'the New Cloud Project dialog');
    await click('create-project-confirm-btn');
    // An edited draft asks before it is left (#137): leave it, it stays in the Workspace.
    await waitFor(`${STORE}.getState().projectLocation.kind === 'cloud' || Boolean(${el('leave-draft-dialog')})`, 'the cloud project or the leave-draft question');
    if (await evalExpr(pageSend, `Boolean(${el('leave-draft-dialog')})`)) await click('leave-draft-discard');
    await waitFor(`${STORE}.getState().projectLocation.kind === 'cloud'`, 'the cloud project to open').catch(async (error) => {
      const visible = await evalExpr(pageSend, `[...document.querySelectorAll('[data-testid]')].map((e) => e.dataset.testid).filter((t) => /dialog|modal|notice|confirm/.test(t)).join(',')`);
      throw new Error(`${error.message}; dialogs on screen: ${visible}`);
    });
    return evalExpr(pageSend, `${STORE}.getState().project.id`);
  };
  const setOffline = (offline) =>
    pageSend('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const rowIds = async () => JSON.parse(await evalExpr(pageSend, `localStorage.getItem('${ROWS_KEY}') ?? '[]'`)).map((r) => r.id);

  await pageSend('Network.enable');
  await waitFor(APP_READY, 'the app to be ready');
  const originalUrl = await evalExpr(pageSend, 'location.href');

  // --- 160: another device deletes the project this tab has open.
  const id = await newCloudProject();
  await waitFor(`${el('cloud-sync-status')}?.dataset.syncStatus === 'synced' && JSON.parse(localStorage.getItem('${ROWS_KEY}') ?? '[]').some((r) => r.id === '${id}')`, 'the new project to be uploaded');
  await evalExpr(pageSend, `(window.__toasts = [], new MutationObserver(() => { const t = ${el('tool-feedback-toast')}; if (t && !window.__toasts.includes(t.textContent)) window.__toasts.push(t.textContent); }).observe(document.body, { childList: true, subtree: true, characterData: true }), true)`);
  await evalExpr(pageSend, `(localStorage.setItem('${ROWS_KEY}', JSON.stringify(JSON.parse(localStorage.getItem('${ROWS_KEY}')).filter((r) => r.id !== '${id}'))), window.dispatchEvent(new Event('focus')), true)`);
  await waitFor(`${STORE}.getState().project.id !== '${id}'`, 'the tab to stop editing the deleted project');
  await waitFor(`window.__toasts.some((t) => /deleted in another tab|已在其他分頁刪除/.test(t))`, 'the "deleted elsewhere" notice');
  console.log('  ✓ [160] The cloud project was deleted elsewhere: the tab says so and opens another project');

  // --- 161: nothing recreates it.
  await evalExpr(pageSend, `${STORE}.getState().addNode({ type: 'shape', position: { x: 30, y: 30 }, data: { label: 'after the deletion', layoutMode: 'manual' } })`);
  await new Promise((r) => setTimeout(r, 1500)); // the debounced save has run
  await evalExpr(pageSend, `(window.dispatchEvent(new Event('focus')), true)`);
  await new Promise((r) => setTimeout(r, 800));
  assert(!(await rowIds()).includes(id), 'The deleted project was not recreated in the cloud', await rowIds());
  const tomb = (await evalExpr(pageSend, idbAll('cloudCache'))).find((e) => e.id === id);
  assert(!tomb || (tomb.gone === true && tomb.dirty === false), 'Only a clean tombstone remains in the cache', tomb);
  console.log('  ✓ [161] Later saves never recreate the deleted cloud project (a tombstone stays)');

  // --- 162: sign out with unsynced edits asks first.
  const localBefore = (await evalExpr(pageSend, idbAll('projects'))).length;
  const unsyncedId = await newCloudProject();
  await waitFor(`${el('cloud-sync-status')}?.dataset.syncStatus === 'synced'`, 'the project to be uploaded');
  await setOffline(true);
  await evalExpr(pageSend, `${STORE}.getState().addNode({ type: 'shape', position: { x: 40, y: 40 }, data: { label: 'offline edit', layoutMode: 'manual' } })`);
  await waitFor(`(async () => (await ${idbAll('cloudCache')}).some((e) => e.id === '${unsyncedId}' && e.dirty))()`, 'the offline edit to be kept in the cache');
  await evalExpr(pageSend, `(window.__confirmMessages = [], window.__confirmAnswer = false, window.confirm = (message) => (window.__confirmMessages.push(message), window.__confirmAnswer), true)`);
  await click('header-settings-btn');
  await waitFor(`Boolean(${el('settings-sign-out')})`, 'Sign out in Settings');
  await click('settings-sign-out');
  await waitFor('window.__confirmMessages.length === 1', 'the unsynced warning');
  const warning = await evalExpr(pageSend, 'window.__confirmMessages[0]');
  assert(/not reached the cloud|還沒上傳到雲端/.test(warning), 'The warning says changes have not reached the cloud', warning);
  await new Promise((r) => setTimeout(r, 400));
  assert(await evalExpr(pageSend, `!${el('sign-in-screen')} && Boolean(${el('settings-account-email')})`), 'Declining keeps the user signed in');
  assert((await evalExpr(pageSend, idbAll('cloudCache'))).some((e) => e.id === unsyncedId && e.dirty), 'Declining keeps the unsynced edit');
  console.log('  ✓ [162] Sign-out with unsynced edits warns; declining changes nothing');

  // --- 163: confirmed.
  await evalExpr(pageSend, '(window.__confirmAnswer = true, true)');
  await click('settings-sign-out');
  await waitFor(SIGN_IN_SHOWN, 'the sign-in screen (signed out)');
  const cache = await evalExpr(pageSend, idbAll('cloudCache'));
  assert(cache.every((e) => e.ownerId !== 'fake-user'), "The account's cloud cache is removed from this device", cache.map((e) => e.id));
  assert((await evalExpr(pageSend, idbAll('projects'))).length >= localBefore, 'Local projects on this device stay');
  console.log("  ✓ [163] Confirmed sign-out removes the account's cloud cache and keeps local projects");
  await setOffline(false);

  // --- 164: the page is never blank while the app starts.
  const script = await pageSend('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__bootSeen = false; new MutationObserver(() => { if (document.querySelector('[data-testid="boot-loading"]')) window.__bootSeen = true; }).observe(document, { childList: true, subtree: true });`,
  });
  await click('sign-in-google');
  await waitFor(APP_READY, 'the app after signing in again');
  assert(await evalExpr(pageSend, 'window.__bootSeen === true'), 'A loading screen was on screen while the app started');
  await pageSend('Page.removeScriptToEvaluateOnNewDocument', { identifier: script.result.identifier });
  console.log('  ✓ [164] The boot loading screen shows until the app mounts');

  if (screenshotsDir) {
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${screenshotsDir}/step164-after-review-fixes.png`, Buffer.from(shot.result.data, 'base64'));
  }
  await pageSend('Page.navigate', { url: originalUrl });
  await waitFor(APP_READY, 'the app after a reload');
}
