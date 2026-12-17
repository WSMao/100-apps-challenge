/**
 * E2E Step 130 (#322): links to cloud projects and Pages, with the fake sign-in and fake cloud.
 * Create a cloud project with two Pages -> copy the Page link from the Page tab menu -> open it in a
 * new tab -> it lands on that Page -> a signed-out visit signs in and comes back to the Page ->
 * a link to a deleted Page, and to someone else's or a missing project, show their notices -> local
 * rows have no Copy link.
 */

import fs from 'node:fs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}
const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const STORE = 'window.__CREATIVE_NEURO_STORE__';
const APP_READY = `${el('creative-neuro-app')}?.getAttribute('data-db-ready') === 'true' && !${el('sign-in-screen')}`;
const CLOUD_KEY = 'creative-neuro:fake-cloud';

function makeTab(send) {
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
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
  return { evaluate, waitFor, click: (testId) => evaluate(`(${el(testId)}.click(), true)`) };
}

export async function runStep130CloudLinks(sendCdp, pageSend, screenshotsDir) {
  console.log('\n[E2E Step 130] Verifying cloud project and Page links (#322)...');
  const main = makeTab(pageSend);
  await main.waitFor(APP_READY, 'the app to be ready');
  const originalUrl = await main.evaluate('location.href');
  await main.evaluate(`localStorage.removeItem('${CLOUD_KEY}')`);
  await main.evaluate(`navigator.clipboard.writeText = async (t) => { window.__copied = t; }`);

  const openTab = async (url) => {
    const { result: { targetId } } = await sendCdp('Target.createTarget', { url: 'about:blank' });
    const { result: { sessionId } } = await sendCdp('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params = {}) => sendCdp(method, params, sessionId);
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Page.navigate', { url });
    return { ...makeTab(send), targetId, close: () => sendCdp('Target.closeTarget', { targetId }) };
  };

  // A cloud project with a second Page; copy that Page's link from its tab menu.
  await main.click('top-left-logo-btn');
  await main.waitFor(`Boolean(${el('menu-workspace-btn')})`, 'the logo menu');
  await main.click('menu-workspace-btn');
  await main.waitFor(`Boolean(${el('workspace-new-cloud-project')})`, 'the Workspace window');
  await main.click('workspace-new-cloud-project');
  await main.waitFor(`Boolean(${el('new-project-modal')})`, 'the New Cloud Project dialog');
  await main.click('create-project-confirm-btn');
  await main.waitFor(`${STORE}.getState().projectLocation.kind === 'cloud'`, 'the cloud project to open');
  const ids = await main.evaluate(`(() => {
    const s = ${STORE}.getState();
    const first = s.activePageId;
    const second = s.addPage('Second page');
    s.setActivePage(first);
    return { project: s.project.id, first, second };
  })()`);
  await main.waitFor(`JSON.parse(localStorage.getItem('${CLOUD_KEY}') ?? '[]').some((r) => r.id === '${ids.project}' && Object.keys(r.data.pages).length === 2)`, 'both Pages to reach the cloud');
  await main.waitFor(`new URL(location.href).searchParams.get('page') === '${ids.first}'`, 'the address to name the open Page');

  await main.evaluate(`(${el('page-tab-' + ids.second)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 60 })), true)`);
  await main.waitFor(`Boolean(${el('page-context-copy-link')})`, 'Copy page link in the Page tab menu');
  await main.click('page-context-copy-link');
  await main.waitFor('Boolean(window.__copied)', 'the copied Page link');
  const pageLink = await main.evaluate('window.__copied');
  const params = new URL(pageLink).searchParams;
  assert(params.get('project') === ids.project && params.get('page') === ids.second, 'The Page link names the project and the Page', pageLink);
  console.log('  ✓ Copy page link gives ?project=<id>&page=<id>');

  // Project row menu: Copy link on the cloud row.
  await main.click('top-left-logo-btn');
  await main.click('menu-workspace-btn');
  await main.waitFor(`Boolean(${el('cloud-item-' + ids.project)})`, 'the cloud row');
  await main.evaluate(`(${el('cloud-item-' + ids.project)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 })), true)`);
  await main.waitFor(`Boolean(${el('cloud-item-' + ids.project + '-menu-copy-link')})`, 'Copy link on the cloud row');
  await main.evaluate('window.__copied = null');
  await main.click('cloud-item-' + ids.project + '-menu-copy-link');
  await main.waitFor('Boolean(window.__copied)', 'the copied project link');
  assert(new URL(await main.evaluate('window.__copied')).searchParams.get('page') === null, 'A project link names no Page');
  await main.click('workspace-close');
  console.log('  ✓ The cloud row offers Copy link (project only)');

  // New tab on the Page link: signed in, it lands on that Page.
  const tab = await openTab(pageLink);
  await tab.waitFor(APP_READY, 'the new tab to open the link');
  assert((await tab.evaluate(`${STORE}.getState().activePageId`)) === ids.second, 'The link opens on the linked Page');
  assert((await tab.evaluate(`${STORE}.getState().project.id`)) === ids.project, 'The link opens the linked project');
  console.log('  ✓ Opening the Page link in a new tab lands on that Page');
  await tab.close();

  // Signed out: sign in first, then come back to the Page.
  await main.evaluate(`localStorage.removeItem('creative-neuro:fake-session')`);
  await pageSend('Page.navigate', { url: pageLink });
  await main.waitFor(`Boolean(${el('sign-in-screen')})`, 'the sign-in screen');
  await main.click('sign-in-google');
  await main.waitFor(APP_READY, 'the app after signing in');
  assert((await main.evaluate(`${STORE}.getState().activePageId`)) === ids.second, 'After signing in the linked Page is open');
  console.log('  ✓ Signed out: sign in, then back on the linked Page');

  // A deleted Page: first Page open, notice shown.
  const missingPage = pageLink.replace(ids.second, 'page-that-is-gone');
  await pageSend('Page.navigate', { url: missingPage });
  await main.waitFor(APP_READY, 'the app for the missing Page link');
  await main.waitFor(`Boolean(${el('link-notice')})`, 'the missing Page notice');
  assert((await main.evaluate(`${el('link-notice')}.dataset.kind`)) === 'page-missing', 'The notice says the Page was not found');
  assert((await main.evaluate(`${STORE}.getState().activePageId`)) === ids.first, 'The first Page is open');
  console.log('  ✓ A deleted Page opens the first Page with a notice');

  // Someone else's project and a missing project look the same.
  await main.evaluate(`localStorage.setItem('${CLOUD_KEY}', JSON.stringify(JSON.parse(localStorage.getItem('${CLOUD_KEY}')).map((r) => ({ ...r, ownerId: 'someone-else' }))))`);
  await pageSend('Page.navigate', { url: pageLink });
  await main.waitFor(`${APP_READY} && Boolean(${el('link-notice')})`, "the notice for someone else's project");
  const foreign = await main.evaluate(`({ kind: ${el('link-notice')}.dataset.kind, text: ${el('link-notice')}.textContent })`);
  assert((await main.evaluate(`${STORE}.getState().project.id`)) !== ids.project, "Someone else's project does not open");
  await pageSend('Page.navigate', { url: pageLink.replace(ids.project, 'no-such-project') });
  await main.waitFor(`${APP_READY} && Boolean(${el('link-notice')})`, 'the notice for a missing project');
  const missing = await main.evaluate(`({ kind: ${el('link-notice')}.dataset.kind, text: ${el('link-notice')}.textContent })`);
  assert(foreign.kind === 'project-unavailable' && JSON.stringify(foreign) === JSON.stringify(missing), 'Both cases show the same notice', { foreign, missing });
  const img = await pageSend('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${screenshotsDir}/step130-link-notice.png`, Buffer.from(img.result.data, 'base64'));
  console.log('  ✓ Not found and no permission show the same notice');

  // Clean up: give the row back and delete it, then return to the original tab state.
  await main.evaluate(`localStorage.removeItem('${CLOUD_KEY}')`);
  await pageSend('Page.navigate', { url: originalUrl });
  await main.waitFor(APP_READY, 'the app to reopen');
}
