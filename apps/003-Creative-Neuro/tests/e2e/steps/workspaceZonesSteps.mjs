/**
 * E2E Step 68 (#141): the Workspace window shows Home / 最近開啟 / 草稿 (no flat project list) with
 * 新增專案 and 開啟檔案 actions; ⌘ + click opens an item in a real new tab, a click opens it here.
 */

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

async function evaluate(send, expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (res.result?.exceptionDetails) {
    throw new Error(res.result.exceptionDetails.exception?.description ?? res.result.exceptionDetails.text);
  }
  return res.result?.result?.value;
}

async function waitFor(send, expression, label, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await evaluate(send, expression).catch(() => false)) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

const click = (testId) => `(document.querySelector('[data-testid="${testId}"]')?.click(), true)`;
const metaClick = (testId) =>
  `(document.querySelector('[data-testid="${testId}"]').dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true })), true)`;
const closeWorkspace = `(document.querySelector('[data-testid="workspace-projects-modal"]')?.parentElement.click(), true)`;

async function openWorkspace(send) {
  await evaluate(send, closeWorkspace);
  await evaluate(send, click('top-left-logo-btn'));
  await waitFor(send, `Boolean(document.querySelector('[data-testid="menu-workspace-btn"]'))`, 'the logo menu');
  await evaluate(send, click('menu-workspace-btn'));
  await waitFor(send, `Boolean(document.querySelector('[data-testid^="recent-item-"]'))`, 'the Workspace window and its recent projects');
}

/** Waits for a new page target whose URL names `projectId`; returns it. */
async function waitForNewTab(sendCdp, projectId, known) {
  const start = Date.now();
  while (Date.now() - start < 8000) {
    const { result } = await sendCdp('Target.getTargets');
    const tab = result.targetInfos.find(
      (t) => t.type === 'page' && !known.has(t.targetId) && t.url.includes(`project=${encodeURIComponent(projectId)}`)
    );
    if (tab) return tab;
    await sleep(100);
  }
  throw new Error(`No new tab opened for ${projectId}`);
}

export async function runStep68WorkspaceZones(sendCdp, pageSend) {
  console.log('\n[E2E Step 68] Verifying the Workspace window zones (#141)...');
  await openWorkspace(pageSend);

  const zones = await evaluate(pageSend, `({
    home: Boolean(document.querySelector('[data-testid="home-panel"]')),
    recent: Boolean(document.querySelector('[data-testid="recent-projects-panel"]')),
    drafts: Boolean(document.querySelector('[data-testid="drafts-panel"]')),
    oldList: document.querySelectorAll('[data-testid^="workspace-project-item-"]').length,
    newProject: [...document.querySelectorAll('[data-testid="workspace-projects-modal"] button')].some((b) => b.textContent.includes('新增專案')),
    openFile: Boolean(document.querySelector('[data-testid="workspace-open-file"]')),
  })`);
  assert(zones.home && zones.recent && zones.drafts && zones.oldList === 0 && zones.newProject && zones.openFile, 'Workspace should show the three zones and two actions only', zones);
  console.log('  ✓ Home, 最近開啟 and 草稿 zones with 新增專案 / 開啟檔案, no flat project list');

  const current = await evaluate(pageSend, `${STORE}.getState().project.id`);
  const recentIds = await evaluate(pageSend, `[...document.querySelectorAll('[data-testid^="recent-open-"]')].map((el) => el.dataset.testid.slice('recent-open-'.length))`);
  const other = recentIds.find((id) => id !== current);
  assert(other, 'Need another recent project', recentIds);

  // ⌘ + click opens a real new tab on that project; this tab stays.
  const known = new Set((await sendCdp('Target.getTargets')).result.targetInfos.map((t) => t.targetId));
  await evaluate(pageSend, metaClick(`recent-open-${other}`));
  const tab = await waitForNewTab(sendCdp, other, known);
  assert((await evaluate(pageSend, `${STORE}.getState().project.id`)) === current, '⌘ + click must not replace this tab');
  await sendCdp('Target.closeTarget', { targetId: tab.targetId });
  console.log('  ✓ ⌘ + click on a recent project opens it in a new tab (?project=)');

  // ⌘ + click on a Home file: staged into IndexedDB, then a new tab opens it.
  const homeFile = await evaluate(pageSend, `document.querySelector('[data-testid^="home-file-"]')?.dataset.testid.slice('home-file-'.length) ?? null`);
  if (homeFile) {
    const fileProjectId = await evaluate(pageSend, `(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('e2e-home');
      return JSON.parse(await (await (await dir.getFileHandle(${JSON.stringify(homeFile)})).getFile()).text()).id;
    })()`);
    const knownNow = new Set((await sendCdp('Target.getTargets')).result.targetInfos.map((t) => t.targetId));
    await evaluate(pageSend, metaClick(`home-file-${homeFile}`));
    const homeTab = await waitForNewTab(sendCdp, fileProjectId, knownNow);
    await sendCdp('Target.closeTarget', { targetId: homeTab.targetId });
    console.log('  ✓ ⌘ + click on a Home file opens it in a new tab');
  }

  // A plain click opens it here.
  await evaluate(pageSend, click(`recent-open-${other}`));
  await sleep(200);
  await evaluate(pageSend, click('leave-draft-discard'));
  await waitFor(pageSend, `${STORE}.getState().project.id === ${JSON.stringify(other)}`, 'the project to open in this tab');
  console.log('  ✓ A plain click opens the project in this tab');
  await evaluate(pageSend, closeWorkspace);
  console.log('  ✓ Step 68 passed');
}
