/**
 * E2E Step 65 (#137, #171): leaving a draft with content asks save / don't save / cancel, through the
 * real Workspace UI, whether or not this tab edited it; an empty draft is left without asking.
 * Closing (reloading) a draft with content gets the browser's own "leave site?" warning.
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
const dblclick = (testId) => `(document.querySelector('[data-testid="${testId}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })), true)`;

/** A new draft with one node, plus the project open before it (to switch to). */
async function draftWithContent(send, name) {
  const ids = await evaluate(send, `(async () => {
    const s = ${STORE}.getState();
    const target = s.project.id;
    const id = s.createProject(${JSON.stringify(name)});
    await new Promise((r) => setTimeout(r, 900)); // adopted by the tab and saved
    ${STORE}.getState().addNode({ type: 'shape', position: { x: 100, y: 100 }, width: 120, height: 60, data: { label: 'content' } });
    await ${STORE}.getState().refreshAvailableProjects();
    return { id, target };
  })()`);
  return ids;
}

async function switchViaWorkspace(send, targetId) {
  await evaluate(send, click('top-left-logo-btn'));
  await waitFor(send, `Boolean(document.querySelector('[data-testid="menu-workspace-btn"]'))`, 'the logo menu');
  await evaluate(send, click('menu-workspace-btn'));
  // #141: projects are opened from 最近開啟 (the target was opened just before, so it is listed);
  // a double-click opens a row (#174).
  await waitFor(send, `Boolean(document.querySelector('[data-testid="recent-item-${targetId}"]'))`, 'the recent entry');
  await evaluate(send, dblclick(`recent-item-${targetId}`));
}

export async function runStep65LeaveDraft(pageSend, dialogEvents) {
  console.log('\n[E2E Step 65] Verifying the reminder when leaving a draft with content (#137, #171)...');

  // Cancel: stay on the draft.
  let { id, target } = await draftWithContent(pageSend, 'E2E leave cancel');
  await switchViaWorkspace(pageSend, target);
  await waitFor(pageSend, DIALOG, 'the leave-draft dialog');
  // A real click reaches the dialog, not the Workspace window it was asked from.
  const onTop = await evaluate(pageSend, `(() => {
    const button = document.querySelector('[data-testid="leave-draft-cancel"]');
    const rect = button.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return Boolean(hit?.closest('[data-testid="leave-draft-dialog"]'));
  })()`);
  assert(onTop, 'The leave-draft dialog should be above the Workspace window');
  console.log('  ✓ The dialog shows above the Workspace window');
  await evaluate(pageSend, click('leave-draft-cancel'));
  await waitFor(pageSend, `!${DIALOG}`, 'the dialog to close');
  assert((await evaluate(pageSend, projectId)) === id, 'Cancel should stay on the draft');
  console.log('  ✓ Cancel keeps the draft open');

  // Don't save: switch, and the draft stays stored as a draft.
  await switchViaWorkspace(pageSend, target);
  await waitFor(pageSend, DIALOG, 'the leave-draft dialog again');
  await evaluate(pageSend, click('leave-draft-discard'));
  await waitFor(pageSend, `${projectId} === ${JSON.stringify(target)}`, 'the switch after "don\'t save"');
  console.log('  ✓ "Don\'t Save" switches and leaves the draft as a draft');

  // #171: a draft with content asks even when this tab has not edited it since opening it.
  // Reopen the draft (whatever `target` is, answer its reminder if any), then leave it unedited.
  await switchViaWorkspace(pageSend, id);
  await sleep(300);
  if (await evaluate(pageSend, DIALOG)) await evaluate(pageSend, click('leave-draft-discard'));
  await waitFor(pageSend, `${projectId} === ${JSON.stringify(id)}`, 'reopening the draft');
  await switchViaWorkspace(pageSend, target);
  await waitFor(pageSend, DIALOG, 'the dialog when leaving an unedited draft with content');
  await evaluate(pageSend, click('leave-draft-discard'));
  await waitFor(pageSend, `${projectId} === ${JSON.stringify(target)}`, 'the switch after "don\'t save"');
  console.log('  ✓ Leaving an unedited draft with content asks too (#171)');

  // An empty draft is left without asking.
  await evaluate(pageSend, `(${STORE}.getState().createProject('E2E leave empty'), true)`);
  await sleep(900);
  await switchViaWorkspace(pageSend, target);
  await waitFor(pageSend, `${projectId} === ${JSON.stringify(target)}`, 'the switch away from the empty draft');
  assert(!(await evaluate(pageSend, DIALOG)), 'Leaving an empty draft should not ask');
  console.log('  ✓ Leaving an empty draft does not ask');

  // Save: the ⌘S flow writes a file (real OPFS handle in place of the picker), then switches.
  ({ id, target } = await draftWithContent(pageSend, 'E2E leave save'));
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
  console.log('  ✓ "Save" writes the draft to a file, then switches');

  // Closing (reloading) a tab on a draft with content gets the browser's "leave site?" warning.
  await draftWithContent(pageSend, 'E2E leave close');
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: 5, y: 400, button: 'left', clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 5, y: 400, button: 'left', clickCount: 1 });
  const before = dialogEvents.length;
  const origin = await evaluate(pageSend, 'performance.timeOrigin');
  await pageSend('Page.reload', {});
  await waitFor(pageSend, `performance.timeOrigin !== ${origin}`, 'the reload after the warning', 10000);
  const warned = dialogEvents.slice(before).some((d) => d.type === 'beforeunload');
  assert(warned, 'Reloading a draft with content should show the beforeunload warning', dialogEvents.slice(before));
  await waitFor(pageSend, `Boolean(${STORE}) && new URL(location.href).searchParams.has('project')`, 'the app after reload', 10000);
  console.log('  ✓ Closing a draft with content shows the browser\'s "leave site?" warning');
  console.log('  ✓ Step 65 passed');
}
