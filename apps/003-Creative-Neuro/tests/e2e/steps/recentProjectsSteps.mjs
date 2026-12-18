/**
 * E2E Step 66 (#138): "最近開啟" in the Workspace window lists recently opened projects; a local-file
 * entry reopens its real file; a deleted file is flagged and can be removed from the list.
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
const projectId = `${STORE}.getState().project.id`;
const dblclick = (testId) => `(document.querySelector('[data-testid="${testId}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })), true)`;

async function openWorkspace(send) {
  await evaluate(send, `(document.querySelector('[data-testid="workspace-projects-modal"]') && document.querySelector('[data-testid="workspace-projects-modal"]').parentElement.click(), true)`);
  await evaluate(send, click('top-left-logo-btn'));
  await waitFor(send, `Boolean(document.querySelector('[data-testid="menu-workspace-btn"]'))`, 'the logo menu');
  await evaluate(send, click('menu-workspace-btn'));
  // The panel shows first, then fills in (#141): wait for its entries.
  await waitFor(send, `Boolean(document.querySelector('[data-testid^="recent-item-"]'))`, 'the recent projects');
}

export async function runStep66RecentProjects(pageSend) {
  console.log('\n[E2E Step 66] Verifying Recent (#138)...');

  // The project saved to e2e-leave-save.neuro.json in Step 65.
  const savedId = await evaluate(pageSend, `(async () => {
    const dir = await navigator.storage.getDirectory();
    return JSON.parse(await (await (await dir.getFileHandle('e2e-leave-save.neuro.json')).getFile()).text()).id;
  })()`);

  await openWorkspace(pageSend);
  const listed = await evaluate(pageSend, `[...document.querySelectorAll('li[data-testid^="recent-item-"]')].map((el) => el.dataset.testid.slice('recent-item-'.length))`);
  const current = await evaluate(pageSend, projectId);
  assert(listed.length > 1 && listed.length <= 10, 'Recent list should hold up to 10 projects', listed);
  assert(listed[0] === current, 'The open project is the most recent', { listed, current });
  assert(listed.includes(savedId), 'The project saved in Step 65 should be listed', { listed, savedId });
  // Expanded, a row shows where it is saved (#174): a file outside Home by its file name.
  await evaluate(pageSend, click(`recent-item-${savedId}-toggle`));
  await waitFor(pageSend, `document.querySelector('[data-testid="recent-item-${savedId}-path"]')?.textContent === 'e2e-leave-save.neuro.json'`, 'the saved path of the file project');
  await evaluate(pageSend, click(`recent-item-${savedId}-toggle`));
  console.log(`  ✓ Recent lists ${listed.length} projects, newest first, with where they are saved`);

  // Reopen the local file from the list.
  await evaluate(pageSend, dblclick(`recent-item-${savedId}`));
  await sleep(200);
  await evaluate(pageSend, click('leave-draft-discard')); // the current project is a draft with content
  await waitFor(pageSend, `${projectId} === ${JSON.stringify(savedId)}`, 'the recent file to open');
  const fileName = await evaluate(pageSend, `${STORE}.getState().projectLocation.fileName ?? null`);
  assert(fileName === 'e2e-leave-save.neuro.json', 'Reopened project is backed by its file', fileName);
  console.log('  ✓ Double-clicking a recent file reopens it from the file');

  // Delete the file, move to another project, then try again: flagged as missing, removable.
  const other = listed.find((id) => id !== savedId);
  await openWorkspace(pageSend);
  await evaluate(pageSend, dblclick(`recent-item-${other}`));
  await sleep(200);
  await evaluate(pageSend, click('leave-draft-discard'));
  await waitFor(pageSend, `${projectId} !== ${JSON.stringify(savedId)}`, 'switching away');
  await evaluate(pageSend, `(async () => { const dir = await navigator.storage.getDirectory(); await dir.removeEntry('e2e-leave-save.neuro.json'); return true; })()`);
  await openWorkspace(pageSend);
  await evaluate(pageSend, dblclick(`recent-item-${savedId}`));
  await sleep(200);
  await evaluate(pageSend, click('leave-draft-discard'));
  await waitFor(pageSend, `document.querySelector('[data-testid="recent-item-${savedId}"]')?.textContent.includes('File not found')`, 'the missing-file flag');
  assert((await evaluate(pageSend, projectId)) !== savedId, 'A missing file must not be opened');
  await evaluate(pageSend, click(`recent-item-${savedId}-options`)); // in the row menu (#175)
  await waitFor(pageSend, `document.querySelector('[data-testid="recent-item-${savedId}-menu-delete"]')?.textContent === 'Remove from Recent'`, 'the row menu');
  await evaluate(pageSend, click(`recent-item-${savedId}-menu-delete`));
  await waitFor(pageSend, `!document.querySelector('[data-testid="recent-item-${savedId}"]')`, 'the entry to be removed');
  console.log('  ✓ A deleted file is flagged as missing and can be removed from the list');

  await evaluate(pageSend, `(document.querySelector('[data-testid="workspace-projects-modal"]')?.parentElement.click(), true)`);
  console.log('  ✓ Step 66 passed');
}
