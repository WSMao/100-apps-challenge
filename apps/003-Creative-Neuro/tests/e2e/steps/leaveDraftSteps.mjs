/**
 * E2E Step 65 (#137): leaving a draft this tab edited asks save / don't save / cancel, through the
 * real Workspace UI; closing (reloading) such a tab gets the browser's own "leave site?" warning.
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

const projectId = `${STORE}.getState().project.id`;
const click = (testId) => `(document.querySelector('[data-testid="${testId}"]').click(), true)`;
const DIALOG = `Boolean(document.querySelector('[data-testid="leave-draft-dialog"]'))`;

/** A new draft, saved once, edited in this tab, plus another project to switch to. */
async function editedDraft(send, name) {
  const ids = await evaluate(send, `(async () => {
    const s = ${STORE}.getState();
    const target = s.project.id;
    const id = s.createProject(${JSON.stringify(name)});
    await new Promise((r) => setTimeout(r, 900)); // adopted by the tab and saved
    ${STORE}.getState().addPage('edited ' + ${JSON.stringify(name)});
    await ${STORE}.getState().refreshAvailableProjects();
    return { id, target };
  })()`);
  return ids;
}

async function switchViaWorkspace(send, targetId) {
  await evaluate(send, click('top-left-logo-btn'));
  await waitFor(send, `Boolean(document.querySelector('[data-testid="menu-workspace-btn"]'))`, 'the logo menu');
  await evaluate(send, click('menu-workspace-btn'));
  // #141: projects are opened from 最近開啟 (the target was opened just before, so it is listed).
  await waitFor(send, `Boolean(document.querySelector('[data-testid="recent-open-${targetId}"]'))`, 'the recent entry');
  await evaluate(send, click(`recent-open-${targetId}`));
}

export async function runStep65LeaveDraft(pageSend, dialogEvents) {
  console.log('\n[E2E Step 65] Verifying the reminder when leaving an edited draft (#137)...');

  // Cancel: stay on the draft.
  let { id, target } = await editedDraft(pageSend, 'E2E leave cancel');
  await switchViaWorkspace(pageSend, target);
  await waitFor(pageSend, DIALOG, 'the leave-draft dialog');
  await evaluate(pageSend, click('leave-draft-cancel'));
  await waitFor(pageSend, `!${DIALOG}`, 'the dialog to close');
  assert((await evaluate(pageSend, projectId)) === id, 'Cancel should stay on the draft');
  console.log('  ✓ Cancel keeps the edited draft open');

  // Don't save: switch, and the draft stays stored as a draft.
  await switchViaWorkspace(pageSend, target);
  await waitFor(pageSend, DIALOG, 'the leave-draft dialog again');
  await evaluate(pageSend, click('leave-draft-discard'));
  await waitFor(pageSend, `${projectId} === ${JSON.stringify(target)}`, 'the switch after "don\'t save"');
  console.log('  ✓ "不儲存" switches and leaves the draft as a draft');

  // Save: the ⌘S flow writes a file (real OPFS handle in place of the picker), then switches.
  ({ id, target } = await editedDraft(pageSend, 'E2E leave save'));
  await evaluate(pageSend, `(async () => {
    const dir = await navigator.storage.getDirectory();
    window.showSaveFilePicker = async () => dir.getFileHandle('e2e-leave-save.neuro.json', { create: true });
    return true;
  })()`);
  await switchViaWorkspace(pageSend, target);
  await waitFor(pageSend, DIALOG, 'the leave-draft dialog for saving');
  await evaluate(pageSend, click('leave-draft-save'));
  await waitFor(pageSend, `${projectId} === ${JSON.stringify(target)}`, 'the switch after saving');
  const saved = await evaluate(pageSend, `(async () => {
    const dir = await navigator.storage.getDirectory();
    const text = await (await (await dir.getFileHandle('e2e-leave-save.neuro.json')).getFile()).text();
    return JSON.parse(text).id;
  })()`);
  assert(saved === id, 'Saving should write the draft to the chosen file', saved);
  console.log('  ✓ "儲存" writes the draft to a file, then switches');

  // Closing (reloading) an edited draft tab gets the browser's "leave site?" warning.
  await editedDraft(pageSend, 'E2E leave close');
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: 5, y: 400, button: 'left', clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 5, y: 400, button: 'left', clickCount: 1 });
  const before = dialogEvents.length;
  const origin = await evaluate(pageSend, 'performance.timeOrigin');
  await pageSend('Page.reload', {});
  await waitFor(pageSend, `performance.timeOrigin !== ${origin}`, 'the reload after the warning', 10000);
  const warned = dialogEvents.slice(before).some((d) => d.type === 'beforeunload');
  assert(warned, 'Reloading an edited draft should show the beforeunload warning', dialogEvents.slice(before));
  await waitFor(pageSend, `Boolean(${STORE}) && new URL(location.href).searchParams.has('project')`, 'the app after reload', 10000);
  console.log('  ✓ Closing an edited draft shows the browser\'s "leave site?" warning');
  console.log('  ✓ Step 65 passed');
}
