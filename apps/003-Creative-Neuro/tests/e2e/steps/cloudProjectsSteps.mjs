/**
 * E2E Step 110 (#320): cloud projects, with the fake sign-in and the fake cloud database of the E2E
 * build (no network). Create a cloud project from the Workspace -> it is auto-saved to the cloud ->
 * after a reload it is still there and listed as Cloud next to the drafts -> a project owned by
 * another account is not visible -> deleting it removes it from the cloud.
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

export async function runStep110CloudProjects(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 110] Verifying cloud projects with the fake sign-in and fake cloud (#320)...');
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
  const closeWorkspace = () => click('workspace-close');

  await waitFor(APP_READY, 'the app to be ready');
  const originalUrl = await evaluate('location.href');
  await evaluate(`localStorage.removeItem('${CLOUD_KEY}')`);

  // Workspace -> New Cloud Project (the name field offers the cloud wording).
  await openWorkspace();
  await click('workspace-new-cloud-project');
  await waitFor(`Boolean(${el('new-project-modal')})`, 'the New Cloud Project dialog');
  assert((await evaluate(`${el('new-project-title')}.textContent`)).length > 0, 'The dialog has a title');
  await click('create-project-confirm-btn');
  await waitFor(`window.__CREATIVE_NEURO_STORE__.getState().projectLocation.kind === 'cloud'`, 'the cloud project to open');
  const created = await evaluate(`(() => { const s = window.__CREATIVE_NEURO_STORE__.getState(); return { id: s.project.id, name: s.project.name }; })()`);

  // An edit is auto-saved to the cloud.
  await evaluate(`window.__CREATIVE_NEURO_STORE__.getState().addNode({ type: 'shape', position: { x: 10, y: 10 }, data: { label: 'E2E cloud marker', layoutMode: 'manual' } })`);
  await waitFor(
    `${cloudRows}.some((r) => r.id === '${created.id}' && Object.values(r.data.nodes).some((n) => n.data?.label === 'E2E cloud marker'))`,
    'the edit to reach the cloud'
  );
  const row = (await evaluate(`${cloudRows}.find((r) => r.id === '${created.id}')`));
  assert(row.ownerId === 'fake-user', 'The cloud row is owned by the signed-in account', row.ownerId);
  assert(
    (await evaluate(`(async () => { const r = indexedDB.open('CreativeNeuroDB'); return new Promise((res) => { r.onsuccess = () => { const g = r.result.transaction('projects').objectStore('projects').get('${created.id}'); g.onsuccess = () => { r.result.close(); res(g.result === undefined); }; }; }); })()`)),
    'A cloud project is not stored in the browser database'
  );
  console.log(`  ✓ Created cloud project "${created.name}" and its edit reached the cloud`);

  // Reload: still there, still cloud, with the edit.
  const cloudUrl = await evaluate('location.href');
  await reload(cloudUrl);
  const reopened = await evaluate(`(() => { const s = window.__CREATIVE_NEURO_STORE__.getState(); return { id: s.project.id, kind: s.projectLocation.kind, labels: Object.values(s.nodes).map((n) => n.data?.label) }; })()`);
  assert(reopened.id === created.id && reopened.kind === 'cloud', 'The cloud project reopens after a reload', reopened);
  assert(reopened.labels.includes('E2E cloud marker'), 'The edit survived the reload', reopened);
  console.log('  ✓ After a reload the cloud project and its edit are still there');

  // Workspace lists it as Cloud next to the drafts, each marked with its location (drafts, if any, say Draft).
  await openWorkspace();
  await waitFor(`Boolean(${el('cloud-item-' + created.id)})`, 'the cloud project in the Cloud list');
  const locations = await evaluate(`(() => ({
    cloud: ${el('cloud-item-' + created.id + '-location')}.dataset.location,
    drafts: [...document.querySelectorAll('[data-testid="drafts-panel"] [data-location]')].map((e) => e.dataset.location),
  }))()`);
  assert(locations.cloud === 'cloud', 'The cloud row is marked Cloud', locations);
  assert(locations.drafts.every((l) => l === 'draft'), 'Drafts are marked Draft', locations);
  const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${screenshotsDir}/step110-cloud-projects.png`, Buffer.from(shot.result.data, 'base64'));
  await closeWorkspace();
  console.log('  ✓ The Workspace lists the cloud project beside the drafts, marked by location');

  // A project of another account is not visible: hand the row to someone else and reload.
  await evaluate(`localStorage.setItem('${CLOUD_KEY}', JSON.stringify(${cloudRows}.map((r) => ({ ...r, ownerId: 'someone-else' }))))`);
  await reload(cloudUrl);
  assert((await evaluate('window.__CREATIVE_NEURO_STORE__.getState().project.id')) !== created.id, "Another account's project does not open");
  await openWorkspace();
  assert(!(await evaluate(`Boolean(${el('cloud-item-' + created.id)})`)), "Another account's project is not listed");
  await closeWorkspace();
  console.log("  ✓ Another account's project is neither listed nor openable");

  // Give it back, then delete it from the Workspace (existing delete flow, confirmed).
  await evaluate(`localStorage.setItem('${CLOUD_KEY}', JSON.stringify(${cloudRows}.map((r) => ({ ...r, ownerId: 'fake-user' }))))`);
  await reload(originalUrl);
  await openWorkspace();
  await waitFor(`Boolean(${el('cloud-item-' + created.id)})`, 'the cloud project listed again');
  await evaluate(`window.confirm = () => true`);
  await evaluate(`${el('cloud-item-' + created.id)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }))`);
  await waitFor(`Boolean(${el('cloud-item-' + created.id + '-menu-delete')})`, 'the row menu');
  assert(await evaluate(`Boolean(${el('cloud-item-' + created.id + '-menu-duplicate')})`), 'A cloud row has Duplicate (#321)');
  assert(!(await evaluate(`Boolean(${el('cloud-item-' + created.id + '-menu-save-as')})`)), 'A cloud row has no Save as');
  await click('cloud-item-' + created.id + '-menu-delete');
  await waitFor(`!${el('cloud-item-' + created.id)}`, 'the cloud project to leave the list');
  assert(!(await evaluate(`${cloudRows}.some((r) => r.id === '${created.id}')`)), 'The cloud row is deleted from the cloud');
  await closeWorkspace();
  console.log('  ✓ Deleting a cloud project removes it from the list and the cloud');

  // Leave the main tab as it was for the steps that follow.
  await reload(originalUrl);
}
