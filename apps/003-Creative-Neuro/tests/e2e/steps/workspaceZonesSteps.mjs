/**
 * E2E Step 68 (#141, #174): the Workspace window shows Home / 最近開啟 / 草稿 as the same rows, with
 * 從檔案開啟 · 新增專案 · × in its header. A click selects a row, ↑/↓ move the selection, Enter or a
 * double-click opens it here, ⌘ + click opens it in a real new tab; a row expands to show details and
 * the project open in this tab has a blue dot.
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
const dblclick = (testId) =>
  `(document.querySelector('[data-testid="${testId}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })), true)`;
const selected = `[...document.querySelectorAll('li[data-selected="true"]')].map((el) => el.dataset.rowKey)`;
const rowKeys = `[...document.querySelectorAll('[data-testid="workspace-projects-modal"] li[data-row-key]')].map((el) => el.dataset.rowKey)`;
const metaClick = (testId) =>
  `(document.querySelector('[data-testid="${testId}"]').dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true })), true)`;
const closeWorkspace = `(document.querySelector('[data-testid="workspace-projects-modal"]')?.parentElement.click(), true)`;

async function openWorkspace(send) {
  await evaluate(send, closeWorkspace);
  await evaluate(send, click('top-left-logo-btn'));
  await waitFor(send, `Boolean(document.querySelector('[data-testid="menu-workspace-btn"]'))`, 'the logo menu');
  await evaluate(send, click('menu-workspace-btn'));
  await waitFor(send, `Boolean(document.querySelector('li[data-testid^="recent-item-"]'))`, 'the Workspace window and its recent projects');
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

async function pressKey(send, key, code, keyCode) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode });
}

export async function runStep68WorkspaceZones(sendCdp, pageSend) {
  console.log('\n[E2E Step 68] Verifying the Workspace window zones and rows (#141, #174)...');
  await openWorkspace(pageSend);

  const layout = await evaluate(pageSend, `(() => {
    const modal = document.querySelector('[data-testid="workspace-projects-modal"]');
    const close = modal.querySelector('[data-testid="workspace-close"]');
    const header = [...close.parentElement.children].map((el) => el.dataset.testid);
    return {
      home: Boolean(modal.querySelector('[data-testid="home-panel"]')),
      recent: Boolean(modal.querySelector('[data-testid="recent-projects-panel"]')),
      drafts: Boolean(modal.querySelector('[data-testid="drafts-panel"]')),
      oldList: modal.querySelectorAll('[data-testid^="workspace-project-item-"]').length,
      header,
      openFileLabel: modal.querySelector('[data-testid="workspace-open-file"]').textContent.trim(),
      closeTextButton: [...modal.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Close'),
      tabLabels: /目前開啟|其他分頁開啟中/.test(modal.textContent),
      sameLook: modal.querySelector('[data-testid="workspace-open-file"]').className === modal.querySelector('[data-testid="workspace-new-project"]').className,
    };
  })()`);
  assert(layout.home && layout.recent && layout.drafts && layout.oldList === 0, 'Workspace should show the three zones, no flat list', layout);
  assert(JSON.stringify(layout.header) === JSON.stringify(['workspace-open-file', 'workspace-new-project', 'workspace-new-cloud-project', 'workspace-close']), 'Header: Open from File, New Project, New Cloud Project, ×', layout.header);
  assert(layout.openFileLabel === 'Open from File' && layout.sameLook, 'Open from File is named so (no ⌘O) and looks like New Project', layout);
  assert(!layout.closeTextButton && !layout.tabLabels, 'No Close button and no open-here / open-elsewhere labels', layout);
  console.log('  ✓ Three zones; header Open from File · New Project · ×; no Close button, no tab labels');

  const current = await evaluate(pageSend, `${STORE}.getState().project.id`);
  const dots = await evaluate(pageSend, `[...document.querySelectorAll('[data-testid$="-open-here"]')].map((el) => el.closest('li').dataset.projectId)`);
  assert(dots.length > 0 && dots.every((id) => id === current), 'Only rows of the project open here have the blue dot', { dots, current });
  console.log('  ✓ The project open in this tab is marked with a blue dot');

  const recentIds = await evaluate(pageSend, `[...document.querySelectorAll('li[data-testid^="recent-item-"]')].map((el) => el.dataset.testid.slice('recent-item-'.length))`);
  const other = recentIds.find((id) => id !== current);
  assert(other, 'Need another recent project', recentIds);

  // A click selects without opening; ↓ moves to the next row (across zones), ↑ back.
  await evaluate(pageSend, click(`recent-item-${other}`));
  await waitFor(pageSend, `JSON.stringify(${selected}) === JSON.stringify(['recent:${other}'])`, 'the clicked row to be selected');
  assert((await evaluate(pageSend, `${STORE}.getState().project.id`)) === current, 'A single click must not open the project');
  const keys = await evaluate(pageSend, rowKeys);
  const at = keys.indexOf(`recent:${other}`);
  await pressKey(pageSend, 'ArrowDown', 'ArrowDown', 40);
  await waitFor(pageSend, `${selected}[0] === ${JSON.stringify(keys[Math.min(at + 1, keys.length - 1)])}`, '↓ to select the next row');
  await pressKey(pageSend, 'ArrowUp', 'ArrowUp', 38);
  await waitFor(pageSend, `${selected}[0] === 'recent:${other}'`, '↑ to select the row again');
  console.log('  ✓ A click selects a row (without opening it); ↑/↓ move the selection');

  // Expanded: name, description, opened, modified, saved path, one per line.
  await evaluate(pageSend, click(`recent-item-${other}-toggle`));
  await waitFor(pageSend, `Boolean(document.querySelector('[data-testid="recent-item-${other}-path"]')?.textContent)`, 'the expanded row and its saved path');
  const details = await evaluate(pageSend, `(() => {
    const el = document.querySelector('[data-testid="recent-item-${other}-details"]');
    return { text: el.textContent, path: el.querySelector('[data-testid="recent-item-${other}-path"]').textContent,
      modified: el.querySelector('[data-testid="recent-item-${other}-modified"]').textContent };
  })()`);
  assert(['Description', 'Last Opened', 'Last Modified', 'Saved To'].every((label) => details.text.includes(label)) && details.path && details.modified, 'An expanded row lists its details', details);
  await evaluate(pageSend, click(`recent-item-${other}-toggle`));
  console.log('  ✓ A row expands to show description, opened / modified dates and where it is saved');

  // ⌘ + click opens a real new tab on that project; this tab stays.
  const known = new Set((await sendCdp('Target.getTargets')).result.targetInfos.map((t) => t.targetId));
  await evaluate(pageSend, metaClick(`recent-item-${other}`));
  const tab = await waitForNewTab(sendCdp, other, known);
  assert((await evaluate(pageSend, `${STORE}.getState().project.id`)) === current, '⌘ + click must not replace this tab');
  await sendCdp('Target.closeTarget', { targetId: tab.targetId });
  console.log('  ✓ ⌘ + click on a recent project opens it in a new tab (?project=)');

  // ⌘ + click on a Home file: staged into IndexedDB, then a new tab opens it.
  const homeFile = await evaluate(pageSend, `document.querySelector('li[data-testid^="home-file-"]')?.dataset.testid.slice('home-file-'.length) ?? null`);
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

  // Enter opens the selected row here.
  await evaluate(pageSend, click(`recent-item-${other}`));
  await pressKey(pageSend, 'Enter', 'Enter', 13);
  await sleep(300);
  await evaluate(pageSend, click('leave-draft-discard'));
  await waitFor(pageSend, `${STORE}.getState().project.id === ${JSON.stringify(other)}`, 'Enter to open the selected project here');
  console.log('  ✓ Enter opens the selected project in this tab');

  // A double-click opens a row here.
  await openWorkspace(pageSend);
  await evaluate(pageSend, dblclick(`recent-item-${current}`));
  await sleep(300);
  await evaluate(pageSend, click('leave-draft-discard'));
  await waitFor(pageSend, `${STORE}.getState().project.id === ${JSON.stringify(current)}`, 'a double-click to open the project here');
  console.log('  ✓ A double-click opens the project in this tab');
  await evaluate(pageSend, closeWorkspace);
  console.log('  ✓ Step 68 passed');
}
