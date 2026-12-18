/**
 * E2E Steps 145-149 (#324): Upload to cloud, with the fake sign-in and fake cloud of the E2E build.
 * 145 a draft with an image is uploaded from the project's own menu: a new cloud project with the
 * content and the image (a new id, files in cloud storage) while the local draft and its image stay.
 * 146 the notice opens the new cloud project, synced, image showing.
 * 147 the Workspace row menu of the draft uploads again (a second, separate cloud project); a cloud
 * row and the open cloud project offer no Upload.
 * 148 offline: refused with a notice, nothing new in the cloud.
 * 149 a cloud error (the fake cloud storage refuses writes) leaves no partial cloud project.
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
const ROWS_KEY = 'creative-neuro:fake-cloud';
const FILES_KEY = 'creative-neuro:fake-cloud-files';
const cloudRows = `JSON.parse(localStorage.getItem('${ROWS_KEY}') ?? '[]')`;
const cloudFiles = `Object.keys(JSON.parse(localStorage.getItem('${FILES_KEY}') ?? '{}'))`;

export async function runStep145UploadToCloud(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 145] Verifying Upload to cloud from the project menu (#324)...');
  const waitFor = (expression, label, timeout) => waitForExpr(pageSend, expression, label, timeout);
  const evaluate = (expression) => evalExpr(pageSend, expression);
  const click = (testId) => evaluate(`(${el(testId)}.click(), true)`);
  const clickCentre = async (testId) => {
    const box = await evaluate(`(() => { const r = ${el(testId)}?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
    assert(box, `"${testId}" is on screen`);
    await clickAt(pageSend, box.x, box.y);
  };
  const imageShows = (id) =>
    `(() => { const img = document.querySelector('.react-flow__node[data-id="${id}"] img'); return Boolean(img && img.complete && img.naturalWidth === 192); })()`;
  const closeWorkspace = () => evaluate(`(${el('workspace-projects-modal')}?.parentElement.click(), true)`);
  const openWorkspace = async () => {
    await click('top-left-logo-btn');
    await waitFor(`Boolean(${el('menu-workspace-btn')})`, 'the logo menu');
    await click('menu-workspace-btn');
    await waitFor(`Boolean(${el('workspace-projects-modal')})`, 'the Workspace window');
  };
  const localAssets = (projectId) =>
    evaluate(`new Promise((res) => { const r = indexedDB.open('CreativeNeuroDB'); r.onsuccess = () => { const g = r.result.transaction('assets').objectStore('assets').getAll(); g.onsuccess = () => { r.result.close(); res(g.result.filter((a) => a.projectId === '${projectId}').length); }; }; })`);
  const localProject = (projectId) =>
    evaluate(`new Promise((res) => { const r = indexedDB.open('CreativeNeuroDB'); r.onsuccess = () => { const g = r.result.transaction('projects').objectStore('projects').get('${projectId}'); g.onsuccess = () => { r.result.close(); const v = g.result; res(v ? { name: v.name, kind: v.location?.kind, assetIds: Object.values(v.nodes).map((n) => n.data?.assetId).filter(Boolean) } : null); }; }; })`);
  const setOffline = (offline) =>
    pageSend('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  await pageSend('Network.enable');
  await waitFor(APP_READY, 'the app to be ready');
  const originalUrl = await evaluate('location.href');
  await evaluate(`(localStorage.removeItem('${FILES_KEY}'), localStorage.removeItem('${ROWS_KEY}'), true)`);
  await evaluate(`new Promise((resolve) => { const r = indexedDB.open('CreativeNeuroDB'); r.onsuccess = () => { const t = r.result.transaction('cloudCache', 'readwrite'); t.objectStore('cloudCache').clear(); t.oncomplete = () => { r.result.close(); resolve(true); }; }; })`);
  await pageSend('Page.navigate', { url: originalUrl });
  await waitFor(APP_READY, 'the app after resetting the fake cloud');

  // A draft with an image and a marker node.
  const localId = await evaluate(`(async () => { const id = ${STORE}.getState().createProject('E2E upload draft'); await new Promise((r) => setTimeout(r, 900)); return id; })()`);
  await waitFor(`${STORE}.getState().project.id === '${localId}'`, 'the draft to open');
  await evaluate(`${STORE}.getState().addNode({ type: 'shape', position: { x: 20, y: 20 }, data: { label: 'E2E upload marker', layoutMode: 'manual' } })`);
  const base64 = solidPngBase64(192, 108);
  await evaluate(`(window.__CREATIVE_NEURO_AI__.setImageService({ async generate() { return { mimeType: 'image/png', base64: ${JSON.stringify(base64)} }; }, async edit() { throw new Error('not used'); } }), true)`);
  await clickCentre('toolbar-generate-image');
  await waitFor(`Boolean(${el('generate-image-dialog')})`, 'the generate dialog');
  await evaluate(`(${el('generate-image-prompt')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'an upload fox' });
  await clickCentre('generate-image-submit');
  await waitFor(`Boolean(${el('generate-image-done')})`, 'the image to be generated');
  const image = await evaluate(`(() => Object.values(${STORE}.getState().nodes).filter((n) => n.type === 'image').map((n) => ({ id: n.id, assetId: n.data.assetId }))[0])()`);
  assert(image?.assetId, 'An Image node with an asset was added', image);
  await waitFor(imageShows(image.id), 'the image to show');

  // Upload from the project's own menu (the logo menu).
  await click('top-left-logo-btn');
  await waitFor(`Boolean(${el('menu-upload-cloud-btn')})`, 'the Upload to cloud item');
  await click('menu-upload-cloud-btn');
  await waitFor(`${el('upload-notice')}?.dataset.kind === 'uploaded'`, 'the upload notice', 15000);
  const rows = await evaluate(cloudRows);
  assert(rows.length === 1, 'Exactly one cloud project was created', rows.map((r) => r.id));
  const cloud = rows[0];
  assert(cloud.id !== localId && cloud.name === 'E2E upload draft', 'The cloud project is new, with the same name', { id: cloud.id, name: cloud.name });
  const cloudNodes = Object.values(cloud.data.nodes);
  assert(cloudNodes.some((n) => n.data?.label === 'E2E upload marker'), 'The cloud project has the content');
  const cloudAssetId = cloudNodes.find((n) => n.type === 'image')?.data.assetId;
  assert(cloudAssetId && cloudAssetId !== image.assetId, 'The cloud image node points at a copied image', { cloudAssetId });
  await waitFor(`${cloudFiles}.some((p) => p.startsWith('fake-user/${cloud.id}/${cloudAssetId}'))`, 'the image file in cloud storage');
  const local = await localProject(localId);
  assert(local?.kind === 'draft' && local.assetIds.includes(image.assetId), 'The local draft is unchanged and keeps its image', local);
  assert((await localAssets(localId)) === 1 && (await localAssets(cloud.id)) === 0, 'The local image stays; the cloud image is not in the browser asset table');
  assert((await evaluate(`${STORE}.getState().project.id`)) === localId, 'This tab still shows the local draft');
  console.log('  ✓ Uploading creates a new cloud project with content and image; the local draft is unchanged');

  console.log('\n[E2E Step 146] Opening the new cloud project from the notice (#324)...');
  const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${screenshotsDir}/step145-upload-notice.png`, Buffer.from(shot.result.data, 'base64'));
  await click('upload-notice-open');
  // Leaving an edited draft asks first (#137); "Don't save" keeps it as a draft.
  await waitFor(`Boolean(${el('leave-draft-dialog')})`, 'the leave-draft question');
  await click('leave-draft-discard');
  await waitFor(`${STORE}.getState().project.id === '${cloud.id}' && ${STORE}.getState().projectLocation.kind === 'cloud'`, 'the cloud project to open');
  await waitFor(`${el('cloud-sync-status')}?.dataset.syncStatus === 'synced'`, 'Synced');
  const cloudImageNode = await evaluate(`(() => Object.values(${STORE}.getState().nodes).find((n) => n.type === 'image')?.id)()`);
  await waitFor(imageShows(cloudImageNode), 'the cloud image to show');
  assert(!(await evaluate(`Boolean(${el('upload-notice')})`)), 'The notice closed once the project opened');
  await click('top-left-logo-btn');
  await waitFor(`Boolean(${el('menu-workspace-btn')})`, 'the logo menu');
  assert(!(await evaluate(`Boolean(${el('menu-upload-cloud-btn')})`)), 'A cloud project offers no Upload to cloud');
  await click('top-left-logo-btn');
  console.log('  ✓ The notice opens the cloud project, synced, image showing; its own menu has no Upload');

  console.log('\n[E2E Step 147] Upload from the Workspace row menu (#324)...');
  await openWorkspace();
  await waitFor(`Boolean(${el(`cloud-item-${cloud.id}-options`)})`, 'the cloud row');
  await click(`cloud-item-${cloud.id}-options`);
  await waitFor(`Boolean(${el(`cloud-item-${cloud.id}-menu`)})`, 'the cloud row menu');
  assert(!(await evaluate(`Boolean(${el(`cloud-item-${cloud.id}-menu-upload`)})`)), 'A cloud row has no Upload to cloud');
  await click(`cloud-item-${cloud.id}-options`);
  await waitFor(`Boolean(${el(`draft-item-${localId}-options`)})`, 'the draft row');
  await click(`draft-item-${localId}-options`);
  await waitFor(`Boolean(${el(`draft-item-${localId}-menu-upload`)})`, 'Upload in the draft row menu');
  await click(`draft-item-${localId}-menu-upload`);
  await waitFor(`${cloudRows}.length === 2`, 'a second cloud project', 15000);
  await waitFor(`${el('upload-notice')}?.dataset.kind === 'uploaded'`, 'the upload notice');
  const second = (await evaluate(cloudRows)).find((r) => r.id !== cloud.id);
  assert(second.name === 'E2E upload draft', 'The row upload made its own cloud project');
  assert((await localProject(localId))?.kind === 'draft', 'The draft is still a draft');
  await closeWorkspace();
  console.log('  ✓ Upload from a row menu makes another new cloud project; the draft stays');

  console.log('\n[E2E Step 148] Upload while offline is refused (#324)...');
  await click('upload-notice-dismiss');
  await openWorkspace();
  await waitFor(`Boolean(${el(`draft-item-${localId}-options`)})`, 'the draft row');
  await setOffline(true);
  await click(`draft-item-${localId}-options`);
  await waitFor(`Boolean(${el(`draft-item-${localId}-menu-upload`)})`, 'Upload in the draft row menu');
  await click(`draft-item-${localId}-menu-upload`);
  await waitFor(`${el('upload-notice')}?.dataset.kind === 'failed'`, 'the failure notice');
  assert((await evaluate(cloudRows)).length === 2, 'Nothing new in the cloud after the offline attempt');
  const filesBefore = await evaluate(cloudFiles);
  await setOffline(false);
  await closeWorkspace();
  await click('upload-notice-dismiss');
  console.log('  ✓ Offline: refused with a notice, nothing created');

  console.log('\n[E2E Step 149] A cloud error leaves no partial cloud project (#324)...');
  // The fake cloud files refuse the owner's writes by being full: make localStorage setItem fail for the files key only.
  await evaluate(`(() => { const original = Storage.prototype.setItem; window.__e2eRestoreSetItem = () => { Storage.prototype.setItem = original; }; Storage.prototype.setItem = function (key, value) { if (key === '${FILES_KEY}') throw new Error('quota'); return original.call(this, key, value); }; return true; })()`);
  await openWorkspace();
  await waitFor(`Boolean(${el(`draft-item-${localId}-options`)})`, 'the draft row');
  await click(`draft-item-${localId}-options`);
  await waitFor(`Boolean(${el(`draft-item-${localId}-menu-upload`)})`, 'Upload in the draft row menu');
  await click(`draft-item-${localId}-menu-upload`);
  await waitFor(`${el('upload-notice')}?.dataset.kind === 'failed'`, 'the failure notice');
  await evaluate('(window.__e2eRestoreSetItem(), true)');
  assert((await evaluate(cloudRows)).length === 2, 'No partial cloud project after the failure');
  assert(JSON.stringify(await evaluate(cloudFiles)) === JSON.stringify(filesBefore), 'No extra cloud images after the failure');
  assert((await localProject(localId))?.kind === 'draft', 'The local draft is untouched');
  await closeWorkspace();
  console.log('  ✓ A cloud error leaves nothing behind');

  await evaluate(`(localStorage.removeItem('${FILES_KEY}'), localStorage.removeItem('${ROWS_KEY}'), true)`);
  await pageSend('Page.navigate', { url: originalUrl });
  await waitFor(APP_READY, 'the app after returning to the original project');
}
