/**
 * E2E Steps 195-199 (#335): the address an external AI gets from the MCP `get_link` tool opens the right project and Page.
 * The server builds it as `<app address>/?project=<id>&page=<id>` (unit-tested through the MCP client); here a real
 * browser opens exactly that address, made the same way, with the fake sign-in and fake cloud. The PNG preview needs the
 * server function and a Supabase project, so it is covered by tests/mcpPreview.test.ts, not here.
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
    if (res.result?.exceptionDetails) throw new Error(res.result.exceptionDetails.exception?.description ?? res.result.exceptionDetails.text);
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

/** What `get_link` returns: the app's own address (here the built page on disk) with the project and Page as query parameters (server/mcpPreviewTools.ts). */
const mcpLink = (base, project, page) => `${base}?project=${encodeURIComponent(project)}&page=${encodeURIComponent(page)}`;

export async function runStep195McpLinks(sendCdp, pageSend, screenshotsDir) {
  console.log('\n[E2E Step 195] Verifying the links the MCP get_link tool returns (#335)...');
  const main = makeTab(pageSend);
  await main.waitFor(APP_READY, 'the app to be ready');
  const originalUrl = await main.evaluate('location.href');
  const origin = await main.evaluate('location.origin + location.pathname'); // the E2E app is a file:// page; on the server this is the site root
  await main.evaluate(`localStorage.removeItem('${CLOUD_KEY}')`);
  await main.evaluate(`navigator.clipboard.writeText = async (t) => { window.__copied = t; }`);

  const openTab = async (url) => {
    const { result: { targetId } } = await sendCdp('Target.createTarget', { url: 'about:blank' });
    const { result: { sessionId } } = await sendCdp('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params = {}) => sendCdp(method, params, sessionId);
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Page.navigate', { url });
    return { ...makeTab(send), send, close: () => sendCdp('Target.closeTarget', { targetId }) };
  };

  // A cloud project with two Pages.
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

  // 195: the address has the same format as the app's own Page link.
  await main.waitFor(`new URL(location.href).searchParams.get('page') === '${ids.first}'`, 'the address to name the open Page');
  await main.evaluate(`(${el('page-tab-' + ids.second)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 60 })), true)`);
  await main.waitFor(`Boolean(${el('page-context-copy-link')})`, 'Copy page link in the Page tab menu');
  await main.click('page-context-copy-link');
  await main.waitFor('Boolean(window.__copied)', 'the copied Page link');
  const appLink = await main.evaluate('window.__copied');
  assert(appLink === mcpLink(origin, ids.project, ids.second), 'The MCP link has the format of the app\'s own Page link', { appLink });
  console.log('  ✓ Step 195: the MCP link has the same format as Copy page link');

  // 196: opening it in a new tab lands on the linked Page.
  const tab = await openTab(mcpLink(origin, ids.project, ids.second));
  await tab.waitFor(APP_READY, 'the new tab to open the MCP link');
  assert((await tab.evaluate(`${STORE}.getState().project.id`)) === ids.project, 'The MCP link opens the linked project');
  assert((await tab.evaluate(`${STORE}.getState().activePageId`)) === ids.second, 'The MCP link opens straight on the linked Page');
  console.log('  ✓ Step 196: the MCP link opens the linked Page');
  const shot = await tab.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${screenshotsDir}/step196-mcp-link-page.png`, Buffer.from(shot.result.data, 'base64'));
  await tab.close();

  // 197: the link of the project's active Page (what get_link returns without a pageId).
  const activeTab = await openTab(mcpLink(origin, ids.project, ids.first));
  await activeTab.waitFor(APP_READY, 'the new tab to open the active Page link');
  assert((await activeTab.evaluate(`${STORE}.getState().activePageId`)) === ids.first, 'The active Page link opens the first Page');
  console.log('  ✓ Step 197: the link of the active Page opens it');
  await activeTab.close();

  // 198: a Page that was deleted after the link was made: first Page and a notice.
  const goneTab = await openTab(mcpLink(origin, ids.project, 'page-that-is-gone'));
  await goneTab.waitFor(`${APP_READY} && Boolean(${el('link-notice')})`, 'the notice for a missing Page');
  assert((await goneTab.evaluate(`${el('link-notice')}.dataset.kind`)) === 'page-missing', 'The notice says the Page was not found');
  assert((await goneTab.evaluate(`${STORE}.getState().activePageId`)) === ids.first, 'The first Page is open');
  console.log('  ✓ Step 198: a link to a Page that is gone opens the first Page with a notice');
  await goneTab.close();

  // 199: a project that is not the signed-in user's opens nothing.
  await main.evaluate(`localStorage.setItem('${CLOUD_KEY}', JSON.stringify(JSON.parse(localStorage.getItem('${CLOUD_KEY}')).map((r) => ({ ...r, ownerId: 'someone-else' }))))`);
  const foreignTab = await openTab(mcpLink(origin, ids.project, ids.second));
  await foreignTab.waitFor(`${APP_READY} && Boolean(${el('link-notice')})`, 'the notice for a project that is not yours');
  assert((await foreignTab.evaluate(`${el('link-notice')}.dataset.kind`)) === 'project-unavailable', 'Someone else\'s project is unavailable');
  assert((await foreignTab.evaluate(`${STORE}.getState().project.id`)) !== ids.project, 'Someone else\'s project does not open');
  console.log('  ✓ Step 199: a link to a project that is not yours opens nothing');
  await foreignTab.close();

  await main.evaluate(`localStorage.removeItem('${CLOUD_KEY}')`);
  await pageSend('Page.navigate', { url: originalUrl });
  await main.waitFor(APP_READY, 'the app to reopen');
}
