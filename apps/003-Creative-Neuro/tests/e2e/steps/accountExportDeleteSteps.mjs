/**
 * E2E Steps 155-159 (#326): taking cloud data with you and deleting the account, with the fake sign-in and
 * fake cloud of the E2E build (no network).
 *  155 a cloud project downloads as .neuro.json with its image embedded (row menu "Download")
 *  156 "Export all my data" downloads every cloud project of the account
 *  157 Delete account needs the typed word, explains the deletion, and Cancel deletes nothing
 *  158 Deleting: signed out, this account's cloud rows/files/cache gone, another account's data and this
 *      device's local projects untouched
 *  159 Signing in again: no cloud projects, local projects still there
 */
import fs from 'node:fs';
import { clickAt, evalExpr, waitForExpr } from './cdpHelpers.mjs';
import { solidPngBase64 } from './aiGenerateImageSteps.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const APP_READY = `${el('creative-neuro-app')}?.getAttribute('data-db-ready') === 'true' && !${el('sign-in-screen')}`;
const SIGN_IN_SHOWN = `Boolean(${el('sign-in-screen')}) && !${el('creative-neuro-app')}`;
const ROWS_KEY = 'creative-neuro:fake-cloud';
const FILES_KEY = 'creative-neuro:fake-cloud-files';
const idbAll = (store) =>
  `new Promise((res) => { const r = indexedDB.open('CreativeNeuroDB'); r.onsuccess = () => { const g = r.result.transaction('${store}').objectStore('${store}').getAll(); g.onsuccess = () => { r.result.close(); res(g.result); }; }; })`;

export async function runStep155AccountExportDelete(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 155-159] Verifying cloud export and account deletion (#326)...');
  const waitFor = (expression, label) => waitForExpr(pageSend, expression, label);
  const click = (testId) => evalExpr(pageSend, `(${el(testId)}.click(), true)`);
  const clickCentre = async (testId) => {
    const box = await evalExpr(pageSend, `(() => { const r = ${el(testId)}?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
    assert(box, `"${testId}" is on screen`);
    await clickAt(pageSend, box.x, box.y);
  };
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
    await waitFor(`${STORE}.getState().projectLocation.kind === 'cloud'`, 'the cloud project to open');
    return evalExpr(pageSend, `${STORE}.getState().project.id`);
  };
  // Downloads are captured as blobs (the page makes them with URL.createObjectURL).
  const captureDownloads = () =>
    evalExpr(pageSend, `(() => { window.__dl = []; if (window.__dlPatched) return true; window.__dlPatched = true; const orig = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__dl.push({ blob: b }); return orig(b); }; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl[window.__dl.length - 1].name = this.download; return click.call(this); }; return true; })()`);
  const downloaded = () =>
    evalExpr(pageSend, `Promise.all(window.__dl.map(async (d) => ({ name: d.name, text: await d.blob.text() })))`);

  await waitFor(APP_READY, 'the app to be ready');
  const originalUrl = await evalExpr(pageSend, 'location.href');
  await evalExpr(pageSend, `(localStorage.removeItem('${FILES_KEY}'), localStorage.removeItem('${ROWS_KEY}'), true)`);

  // --- 155: one cloud project with an image.
  const firstId = await newCloudProject();
  const base64 = solidPngBase64(192, 108);
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setImageService({ async generate() { return { mimeType: 'image/png', base64: ${JSON.stringify(base64)} }; }, async edit() { throw new Error('not used'); } }), true)`);
  await clickCentre('toolbar-generate-image');
  await waitFor(`Boolean(${el('generate-image-dialog')})`, 'the generate dialog');
  await evalExpr(pageSend, `(${el('generate-image-prompt')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'a cloud fox' });
  await clickCentre('generate-image-submit');
  await waitFor(`Boolean(${el('generate-image-done')})`, 'the image to be generated');
  const assetId = await evalExpr(pageSend, `Object.values(${STORE}.getState().nodes).find((n) => n.type === 'image').data.assetId`);
  await waitFor(`JSON.parse(localStorage.getItem('${ROWS_KEY}') ?? '[]').some((r) => r.id === '${firstId}' && Object.values(r.data.nodes).some((n) => n.data?.assetId === '${assetId}'))`, 'the project with the image to be saved');
  await waitFor(`Object.keys(JSON.parse(localStorage.getItem('${FILES_KEY}') ?? '{}')).some((p) => p.includes('${assetId}'))`, 'the image file to reach cloud storage');

  await openWorkspace();
  await captureDownloads();
  await waitFor(`Boolean(${el('cloud-item-' + firstId)})`, 'the cloud project listed');
  await evalExpr(pageSend, `${el('cloud-item-' + firstId)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }))`);
  await waitFor(`Boolean(${el('cloud-item-' + firstId + '-menu-download')})`, 'the Download menu item');
  await click('cloud-item-' + firstId + '-menu-download');
  await waitFor('window.__dl.length === 1 && window.__dl[0].name', 'the download');
  const [single] = await downloaded();
  assert(single.name.endsWith('.neuro.json'), 'The download is a .neuro.json', single.name);
  const parsed = JSON.parse(single.text);
  assert(parsed.project?.id === firstId, 'The file holds the cloud project', parsed.project?.id);
  assert(String(parsed.assets?.[assetId]?.dataUrl).startsWith('data:image/png;base64,'), 'The image is embedded in the file', Object.keys(parsed.assets ?? {}));
  console.log('  ✓ [155] Download gives a .neuro.json with the image embedded');

  // --- 156: export all.
  await click('workspace-close');
  const secondId = await newCloudProject();
  await openWorkspace();
  await captureDownloads();
  await waitFor(`Boolean(${el('cloud-export-all')})`, 'the Export all button');
  await click('cloud-export-all');
  await waitFor('window.__dl.length === 2 && window.__dl.every((d) => d.name)', 'both downloads');
  const all = await downloaded();
  const ids = all.map((d) => JSON.parse(d.text).project.id).sort();
  assert(JSON.stringify(ids) === JSON.stringify([firstId, secondId].sort()), 'Export all has every cloud project once', ids);
  assert(all.some((d) => d.text.includes('data:image/png;base64,')), 'Export all includes the images');
  assert(new Set(all.map((d) => d.name)).size === 2, 'The files have different names', all.map((d) => d.name));
  console.log('  ✓ [156] Export all my data downloads every cloud project with images');
  await click('workspace-close');

  // --- 157: confirmation.
  const otherRow = { id: 'other-p', ownerId: 'someone-else', name: 'Other', description: '', pageCount: 1, projectUpdatedAt: 1, version: 1, data: { id: 'other-p' } };
  await evalExpr(pageSend, `(() => { localStorage.setItem('${ROWS_KEY}', JSON.stringify([...JSON.parse(localStorage.getItem('${ROWS_KEY}')), ${JSON.stringify(otherRow)}])); const f = JSON.parse(localStorage.getItem('${FILES_KEY}')); f['someone-else/other-p/img'] = 'data:image/png;base64,AAAA'; localStorage.setItem('${FILES_KEY}', JSON.stringify(f)); return true; })()`);
  const localBefore = (await evalExpr(pageSend, idbAll('projects'))).length;
  const cacheBefore = (await evalExpr(pageSend, idbAll('cloudCache'))).filter((e) => e.ownerId === 'fake-user').length;
  assert(cacheBefore >= 2, 'The account has cloud cache entries on this device', cacheBefore);
  await click('header-settings-btn');
  await waitFor(`Boolean(${el('settings-delete-account')})`, 'Delete account in Settings');
  await click('settings-delete-account');
  await waitFor(`Boolean(${el('delete-account-dialog')})`, 'the delete dialog');
  const explain = await evalExpr(pageSend, `${el('delete-account-dialog')}.textContent`);
  assert(/cannot be undone|無法復原/.test(explain), 'The dialog says it cannot be undone', explain);
  assert(/not touched|不會被動到/.test(explain), 'The dialog says local data is untouched', explain);
  assert(await evalExpr(pageSend, `${el('delete-account-confirm')}.disabled`), 'Confirm is disabled until the word is typed');
  const word = /(DELETE|刪除帳號)/.exec(await evalExpr(pageSend, `${el('delete-account-dialog')}.querySelector('label').textContent`))?.[1];
  assert(word, 'The dialog names the word to type');
  await evalExpr(pageSend, `(${el('delete-account-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text: word.slice(0, -1) });
  assert(await evalExpr(pageSend, `${el('delete-account-confirm')}.disabled`), 'A partly typed word does not enable Confirm');
  await click('delete-account-cancel');
  await waitFor(`!${el('delete-account-dialog')}`, 'the dialog to close');
  assert(JSON.parse(await evalExpr(pageSend, `localStorage.getItem('${ROWS_KEY}')`)).filter((r) => r.ownerId === 'fake-user').length === 2, 'Cancel deleted nothing');
  console.log('  ✓ [157] Delete account explains, needs the typed word, and Cancel deletes nothing');

  // --- 158: delete.
  await click('settings-delete-account');
  await waitFor(`Boolean(${el('delete-account-dialog')})`, 'the delete dialog again');
  await evalExpr(pageSend, `(${el('delete-account-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text: word });
  await waitFor(`!${el('delete-account-confirm')}.disabled`, 'Confirm to enable');
  if (screenshotsDir) {
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${screenshotsDir}/step158-delete-account.png`, Buffer.from(shot.result.data, 'base64'));
  }
  await click('delete-account-confirm');
  await waitFor(SIGN_IN_SHOWN, 'the sign-in screen (signed out)');
  const rows = JSON.parse(await evalExpr(pageSend, `localStorage.getItem('${ROWS_KEY}')`));
  const files = Object.keys(JSON.parse(await evalExpr(pageSend, `localStorage.getItem('${FILES_KEY}')`)));
  assert(rows.every((r) => r.ownerId !== 'fake-user') && rows.some((r) => r.ownerId === 'someone-else'), "The account's rows are gone, another account's stay", rows.map((r) => r.ownerId));
  assert(files.every((p) => !p.startsWith('fake-user/')) && files.includes('someone-else/other-p/img'), "The account's files are gone, another account's stay", files);
  assert((await evalExpr(pageSend, idbAll('cloudCache'))).every((e) => e.ownerId !== 'fake-user'), "The account's cloud cache is removed");
  assert((await evalExpr(pageSend, idbAll('projects'))).length === localBefore, 'Local projects on this device are untouched');
  console.log('  ✓ [158] Deleting signs out and removes only this account\'s cloud rows, files and cache');

  // --- 159: sign in again.
  await click('sign-in-google');
  await waitFor(APP_READY, 'the app after signing in again');
  await openWorkspace();
  await waitFor(`Boolean(${el('cloud-empty')})`, 'no cloud projects');
  assert((await evalExpr(pageSend, idbAll('projects'))).length === localBefore, 'Local projects are still there');
  await click('workspace-close');
  console.log('  ✓ [159] Signing in again: no cloud projects, local projects remain');

  await pageSend('Page.navigate', { url: originalUrl });
  await waitFor(APP_READY, 'the app after a reload');
}
