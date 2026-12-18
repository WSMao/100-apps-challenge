/**
 * E2E Step 69 (#172): the draft open in this tab can be deleted from the Workspace window. It is gone
 * from IndexedDB and never written back; the Workspace stays open to choose what to open next, and
 * closing it without choosing starts a new empty draft.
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
const MODAL = `Boolean(document.querySelector('[data-testid="workspace-projects-modal"]'))`;
const storedProject = (id) => `new Promise((res) => {
  const r = indexedDB.open('CreativeNeuroDB');
  r.onsuccess = () => { const db = r.result; const g = db.transaction('projects').objectStore('projects').get(${JSON.stringify(id)});
    g.onsuccess = () => { res(g.result ?? null); db.close(); }; };
})`;

export async function runStep69DeleteOpenProject(pageSend) {
  console.log('\n[E2E Step 69] Verifying deleting the project open in this tab (#172)...');

  const id = await evaluate(pageSend, `(async () => {
    const id = ${STORE}.getState().createProject('E2E delete open');
    await new Promise((r) => setTimeout(r, 900)); // adopted by the tab and saved
    ${STORE}.getState().addNode({ type: 'shape', position: { x: 80, y: 80 }, width: 120, height: 60, data: { label: 'to delete' } });
    await new Promise((r) => setTimeout(r, 900));
    return id;
  })()`);
  assert(await evaluate(pageSend, `${storedProject(id)}.then(Boolean)`), 'The new draft should be stored first');

  await evaluate(pageSend, click('top-left-logo-btn'));
  await waitFor(pageSend, `Boolean(document.querySelector('[data-testid="menu-workspace-btn"]'))`, 'the logo menu');
  await evaluate(pageSend, click('menu-workspace-btn'));
  await waitFor(pageSend, `Boolean(document.querySelector('[data-testid="draft-item-${id}-options"]'))`, 'the menu button of the open draft');

  await evaluate(pageSend, `(window.__e2eConfirm = window.confirm, window.confirm = () => true, true)`);
  await evaluate(pageSend, click(`draft-item-${id}-options`)); // Delete is in the row menu (#175)
  await waitFor(pageSend, `Boolean(document.querySelector('[data-testid="draft-item-${id}-menu-delete"]'))`, 'the row menu');
  await evaluate(pageSend, click(`draft-item-${id}-menu-delete`));
  await waitFor(pageSend, `${storedProject(id)}.then((p) => p === null)`, 'the open draft to be deleted');
  // Edits after deleting would have been auto-saved before #172; nothing writes it back now.
  await evaluate(pageSend, `(${STORE}.getState().addPage('after delete'), true)`);
  await sleep(1000);
  assert((await evaluate(pageSend, storedProject(id))) === null, 'The deleted draft must not be written back');
  assert(await evaluate(pageSend, MODAL), 'The Workspace window should stay open after deleting the open project');
  assert(!(await evaluate(pageSend, `new URL(location.href).searchParams.has('project')`)), 'The URL should no longer name the deleted project');
  console.log('  ✓ The open draft is deleted, stays deleted, and the Workspace window stays open');

  // Closing the Workspace without choosing starts a new empty draft.
  await evaluate(pageSend, `(document.querySelector('[data-testid="workspace-projects-modal"]').parentElement.click(), true)`);
  await waitFor(
    pageSend,
    `(() => { const s = ${STORE}.getState(); return s.project.id !== ${JSON.stringify(id)} && Object.keys(s.nodes).length === 0
      && new URL(location.href).searchParams.get('project') === s.project.id; })()`,
    'a new empty draft after closing the Workspace'
  );
  await evaluate(pageSend, `(window.confirm = window.__e2eConfirm, true)`);
  console.log('  ✓ Closing the Workspace without choosing starts a new empty draft');
  console.log('  ✓ Step 69 passed');
}
