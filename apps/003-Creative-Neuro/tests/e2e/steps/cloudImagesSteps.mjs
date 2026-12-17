/**
 * E2E Step 125 (#321): images of cloud projects, with the fake sign-in and fake cloud of the E2E
 * build (no network). A cloud project gets an image from the toolbar's AI generation (fake image
 * service) -> the image file lands in cloud file storage under the account's own folder, never in
 * the browser's asset table -> it still shows after a reload -> the account's folder rule hides it
 * from another account -> deleting the cloud project deletes its image files.
 */
import fs from 'node:fs';
import { clickAt, evalExpr, sleep, waitForExpr } from './cdpHelpers.mjs';
import { solidPngBase64 } from './aiGenerateImageSteps.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const APP_READY = `${el('creative-neuro-app')}?.getAttribute('data-db-ready') === 'true' && !${el('sign-in-screen')}`;
const FILES_KEY = 'creative-neuro:fake-cloud-files';
const files = `Object.keys(JSON.parse(localStorage.getItem('${FILES_KEY}') ?? '{}'))`;

export async function runStep125CloudImages(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 125] Verifying images of cloud projects in the fake cloud file storage (#321)...');
  const waitFor = (expression, label) => waitForExpr(pageSend, expression, label);
  const click = (testId) => evalExpr(pageSend, `(${el(testId)}.click(), true)`);
  const clickCentre = async (testId) => {
    const box = await evalExpr(pageSend, `(() => { const r = ${el(testId)}?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
    assert(box, `"${testId}" is on screen`);
    await clickAt(pageSend, box.x, box.y);
  };
  const reload = async (url) => {
    await pageSend('Page.navigate', { url });
    await waitFor(APP_READY, 'the app after a reload');
  };
  const openWorkspace = async () => {
    await click('top-left-logo-btn');
    await waitFor(`Boolean(${el('menu-workspace-btn')})`, 'the logo menu');
    await click('menu-workspace-btn');
    await waitFor(`Boolean(${el('workspace-projects-modal')})`, 'the Workspace window');
  };
  const imageShows = (id) =>
    `(() => { const img = document.querySelector('.react-flow__node[data-id="${id}"] img'); return Boolean(img && img.complete && img.naturalWidth === 192); })()`;

  await waitFor(APP_READY, 'the app to be ready');
  const originalUrl = await evalExpr(pageSend, 'location.href');
  await evalExpr(pageSend, `(localStorage.removeItem('${FILES_KEY}'), localStorage.removeItem('creative-neuro:fake-cloud'), true)`);

  // A new cloud project, then an image generated from the toolbar (a fake image service answers at once).
  await openWorkspace();
  await click('workspace-new-cloud-project');
  await waitFor(`Boolean(${el('new-project-modal')})`, 'the New Cloud Project dialog');
  await click('create-project-confirm-btn');
  await waitFor(`${STORE}.getState().projectLocation.kind === 'cloud'`, 'the cloud project to open');
  const projectId = await evalExpr(pageSend, `${STORE}.getState().project.id`);
  const base64 = solidPngBase64(192, 108);
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setImageService({ async generate() { return { mimeType: 'image/png', base64: ${JSON.stringify(base64)} }; }, async edit() { throw new Error('not used'); } }), true)`);
  await clickCentre('toolbar-generate-image');
  await waitFor(`Boolean(${el('generate-image-dialog')})`, 'the generate dialog');
  await evalExpr(pageSend, `(${el('generate-image-prompt')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'a cloud fox' });
  await clickCentre('generate-image-submit');
  await waitFor(`Boolean(${el('generate-image-done')})`, 'the image to be generated');
  const image = await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); return Object.values(s.nodes).filter((n) => n.type === 'image').map((n) => ({ id: n.id, assetId: n.data.assetId }))[0]; })()`);
  assert(image?.assetId, 'An Image node with an asset was added', image);
  await waitFor(imageShows(image.id), 'the image to show on the canvas');

  // The file is in cloud storage under the account's folder; the browser's asset table has none of it.
  await waitFor(`${files}.some((p) => p.startsWith('fake-user/${projectId}/${image.assetId}'))`, 'the image file to reach cloud storage');
  const keys = await evalExpr(pageSend, files);
  assert(keys.every((p) => p.startsWith('fake-user/')), 'Every cloud file is under the signed-in account', keys);
  const localAssets = await evalExpr(pageSend, `new Promise((res) => { const r = indexedDB.open('CreativeNeuroDB'); r.onsuccess = () => { const g = r.result.transaction('assets').objectStore('assets').getAll(); g.onsuccess = () => { r.result.close(); res(g.result.filter((a) => a.projectId === '${projectId}').length); }; }; })`);
  assert(localAssets === 0, 'The cloud project has no row in the browser asset table', localAssets);
  console.log('  ✓ The generated image is stored in cloud file storage, not in the browser asset table');

  // Wait until the project itself is saved with the image, then reload: the image is still there.
  await waitFor(`JSON.parse(localStorage.getItem('creative-neuro:fake-cloud') ?? '[]').some((r) => r.id === '${projectId}' && Object.values(r.data.nodes).some((n) => n.data?.assetId === '${image.assetId}'))`, 'the project with the image to be saved');
  const cloudUrl = await evalExpr(pageSend, 'location.href');
  await reload(cloudUrl);
  await waitFor(imageShows(image.id), 'the image to show after a reload');
  if (screenshotsDir) {
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${screenshotsDir}/step125-cloud-image.png`, Buffer.from(shot.result.data, 'base64'));
  }
  console.log('  ✓ After a reload the image still shows (read back from cloud storage)');

  // Another account's folder is not readable: move the files to someone else and reload.
  const renameOwner = (from, to) => evalExpr(pageSend, `(() => { const all = JSON.parse(localStorage.getItem('${FILES_KEY}')); localStorage.setItem('${FILES_KEY}', JSON.stringify(Object.fromEntries(Object.entries(all).map(([p, v]) => ['${to}/' + p.slice('${from}/'.length), v])))); return true; })()`);
  await renameOwner('fake-user', 'someone-else');
  await reload(cloudUrl);
  await sleep(500);
  assert(!(await evalExpr(pageSend, imageShows(image.id))), "Another account's image does not show");
  await renameOwner('someone-else', 'fake-user');
  console.log("  ✓ Files in another account's folder are not readable");

  // Deleting the cloud project from the Workspace deletes its image files.
  await reload(originalUrl);
  await openWorkspace();
  await waitFor(`Boolean(${el('cloud-item-' + projectId)})`, 'the cloud project listed');
  await evalExpr(pageSend, `window.confirm = () => true`);
  await evalExpr(pageSend, `${el('cloud-item-' + projectId)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }))`);
  await waitFor(`Boolean(${el('cloud-item-' + projectId + '-menu-delete')})`, 'the row menu');
  assert(await evalExpr(pageSend, `Boolean(${el('cloud-item-' + projectId + '-menu-duplicate')})`), 'A cloud row has Duplicate (#321)');
  assert(!(await evalExpr(pageSend, `Boolean(${el('cloud-item-' + projectId + '-menu-save-as')})`)), 'A cloud row has no Save as');
  await click('cloud-item-' + projectId + '-menu-delete');
  await waitFor(`!${el('cloud-item-' + projectId)}`, 'the cloud project to leave the list');
  await waitFor(`!${files}.some((p) => p.includes('/${projectId}/'))`, 'the image files to be deleted');
  await click('workspace-close');
  console.log('  ✓ Deleting the cloud project deleted its image files');

  await reload(originalUrl);
}
