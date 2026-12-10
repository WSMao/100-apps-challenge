/**
 * E2E Step 70 (#175): a Workspace row's menu, opened by right-click or the ⋯ button, offers Open /
 * Open in new tab / Copy link / Save as / Duplicate / Delete. Expanded, a row edits its description,
 * and a draft (only a draft) its name.
 */

import path from 'node:path';
import fs from 'node:fs';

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

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const click = (testId) => `(${el(testId)}.click(), true)`;
const exists = (testId) => `Boolean(${el(testId)})`;
const text = (testId) => `${el(testId)}?.textContent`;
const typeInto = (testId, value) => `(() => {
  const input = ${el(testId)};
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`;
const draftRowsNamed = (name) =>
  `[...document.querySelectorAll('li[data-testid^="draft-item-"]')].filter((li) => li.querySelector('[data-testid$="-name"]')?.textContent === ${JSON.stringify(name)}).map((li) => li.dataset.projectId)`;

async function openWorkspace(send) {
  await evaluate(send, `(document.querySelector('[data-testid="workspace-projects-modal"]')?.parentElement.click(), true)`);
  await evaluate(send, click('top-left-logo-btn'));
  await waitFor(send, exists('menu-workspace-btn'), 'the logo menu');
  await evaluate(send, click('menu-workspace-btn'));
  await waitFor(send, `Boolean(document.querySelector('li[data-testid^="draft-item-"]'))`, 'the Workspace rows');
}

async function openMenu(send, rowTestId) {
  await evaluate(send, click(`${rowTestId}-options`));
  await waitFor(send, exists(`${rowTestId}-menu`), `the menu of ${rowTestId}`);
}

export async function runStep70WorkspaceRowMenu(sendCdp, pageSend, screenshotsDir) {
  console.log('\n[E2E Step 70] Verifying the Workspace row menu and editing (#175)...');

  const id = await evaluate(pageSend, `(async () => {
    const id = ${STORE}.getState().createProject('E2E menu draft');
    await new Promise((r) => setTimeout(r, 900));
    ${STORE}.getState().addNode({ type: 'shape', position: { x: 60, y: 60 }, width: 120, height: 60, data: { label: 'menu' } });
    await new Promise((r) => setTimeout(r, 900));
    return id;
  })()`);
  const row = `draft-item-${id}`;
  await openWorkspace(pageSend);

  // Right-click opens the menu with the six actions; Escape closes it.
  await evaluate(pageSend, `(${el(row)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 400, clientY: 300 })), true)`);
  await waitFor(pageSend, exists(`${row}-menu`), 'the menu on right-click');
  const labels = await evaluate(pageSend, `[...${el(`${row}-menu`)}.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent)`);
  assert(JSON.stringify(labels) === JSON.stringify(['Open', 'Open in new tab', 'Copy link', 'Save as', 'Duplicate', 'Delete']), 'Row menu actions', labels);
  const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(screenshotsDir, '70_workspace_row_menu.png'), Buffer.from(shot.result.data, 'base64'));
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await waitFor(pageSend, `!${exists(`${row}-menu`)}`, 'Escape to close the menu');
  console.log('  ✓ Right-click opens the row menu: Open / Open in new tab / Copy link / Save as / Duplicate / Delete');

  // Copy link: the ?project= address of this project.
  await evaluate(pageSend, `(window.__copied = null, navigator.clipboard.writeText = async (t) => { window.__copied = t; }, true)`);
  await openMenu(pageSend, row);
  await evaluate(pageSend, click(`${row}-menu-copy-link`));
  await waitFor(pageSend, `Boolean(window.__copied)`, 'the copied link');
  const copied = await evaluate(pageSend, 'window.__copied');
  assert(new URL(copied).searchParams.get('project') === id, 'Copy link copies the ?project= address', copied);
  console.log('  ✓ Copy link copies the project address (?project=)');

  // Open in new tab.
  const known = new Set((await sendCdp('Target.getTargets')).result.targetInfos.map((t) => t.targetId));
  await openMenu(pageSend, row);
  await evaluate(pageSend, click(`${row}-menu-open-new-tab`));
  let tab = null;
  for (let i = 0; i < 80 && !tab; i++) {
    tab = (await sendCdp('Target.getTargets')).result.targetInfos.find((t) => t.type === 'page' && !known.has(t.targetId) && t.url.includes(`project=${id}`));
    if (!tab) await sleep(100);
  }
  assert(tab, 'Open in new tab should open a tab on the project');
  await sendCdp('Target.closeTarget', { targetId: tab.targetId });
  console.log('  ✓ Open in new tab opens the project in a new tab');

  // Duplicate: a new draft "… copy".
  await openMenu(pageSend, row);
  await evaluate(pageSend, click(`${row}-menu-duplicate`));
  await waitFor(pageSend, `${draftRowsNamed('E2E menu draft copy')}.length === 1`, 'the duplicate among the drafts');
  const copyId = (await evaluate(pageSend, draftRowsNamed('E2E menu draft copy')))[0];
  assert(copyId && copyId !== id, 'The duplicate is a new project', copyId);
  console.log('  ✓ Duplicate adds a new draft "… copy"');

  // Editing: the description, then the draft's name.
  await evaluate(pageSend, click(`${row}-toggle`));
  await waitFor(pageSend, exists(`${row}-description-line-edit`), 'the description edit button');
  await evaluate(pageSend, click(`${row}-description-line-edit`));
  await evaluate(pageSend, typeInto(`${row}-description-line-input`, 'Edited from the Workspace'));
  await evaluate(pageSend, click(`${row}-description-line-save`));
  await waitFor(pageSend, `${text(`${row}-description`)} === 'Edited from the Workspace'`, 'the new description');
  assert((await evaluate(pageSend, `${STORE}.getState().project.description`)) === 'Edited from the Workspace', 'The open project has the new description');
  await evaluate(pageSend, click(`${row}-name-line-edit`));
  await evaluate(pageSend, typeInto(`${row}-name-line-input`, 'E2E menu renamed'));
  await evaluate(pageSend, click(`${row}-name-line-save`));
  await waitFor(pageSend, `${text(`${row}-name`)} === 'E2E menu renamed'`, 'the new name');
  console.log('  ✓ An expanded row edits its description, and a draft its name');

  // Save as on the (closed) duplicate: written to the chosen file, which becomes its master copy.
  await evaluate(pageSend, `(async () => {
    const dir = await navigator.storage.getDirectory();
    const names = ['e2e-menu-saved.neuro.json', 'e2e-menu-open.neuro.json'];
    window.showSaveFilePicker = async () => dir.getFileHandle(names.shift(), { create: true });
    return true;
  })()`);
  await openMenu(pageSend, `draft-item-${copyId}`);
  await evaluate(pageSend, click(`draft-item-${copyId}-menu-save-as`));
  await waitFor(pageSend, `!${exists(`draft-item-${copyId}`)}`, 'the saved duplicate to leave the drafts');
  const savedId = await evaluate(pageSend, `(async () => {
    const dir = await navigator.storage.getDirectory();
    return JSON.parse(await (await (await dir.getFileHandle('e2e-menu-saved.neuro.json')).getFile()).text()).id;
  })()`);
  assert(savedId === copyId, 'Save as writes the project to the chosen file', savedId);
  console.log('  ✓ Save as writes a draft to the chosen file (it leaves the drafts)');

  // A file project cannot be renamed here, but its description can be edited.
  await evaluate(pageSend, `(window.__e2eConfirm = window.confirm, true)`);
  const recentRow = `recent-item-${id}`;
  await waitFor(pageSend, exists(`draft-item-${id}-options`), 'the edited draft');
  await openMenu(pageSend, `draft-item-${id}`);
  await evaluate(pageSend, click(`draft-item-${id}-menu-save-as`)); // the open draft → a file project too
  await waitFor(pageSend, `${STORE}.getState().projectLocation.kind === 'file'`, 'the open draft to become a file project');
  await waitFor(pageSend, exists(`${recentRow}-toggle`), 'its recent row');
  if (!(await evaluate(pageSend, exists(`${recentRow}-details`)))) await evaluate(pageSend, click(`${recentRow}-toggle`));
  await waitFor(pageSend, exists(`${recentRow}-description-line-edit`), 'the description edit button of a file project');
  assert(!(await evaluate(pageSend, exists(`${recentRow}-name-line-edit`))), 'A file project has no name edit button (#173)');
  console.log('  ✓ A file project offers no rename, only the description');

  await evaluate(pageSend, `(window.confirm = window.__e2eConfirm, true)`);
  await evaluate(pageSend, `(document.querySelector('[data-testid="workspace-projects-modal"]')?.parentElement.click(), true)`);
  console.log('  ✓ Step 70 passed');
}
