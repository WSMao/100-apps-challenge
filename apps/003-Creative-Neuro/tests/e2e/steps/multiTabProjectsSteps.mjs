/**
 * E2E Step 61 (#135, ADR-0008): the same project open and editable in several tabs. Switching tabs
 * (real `Target.activateTarget`, which fires real focus/blur) saves the tab being left and reloads
 * the tab being entered. A project deleted in one tab is reported in the other on focus.
 */

import path from 'node:path';
import fs from 'node:fs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(condition, message, detail) {
  if (!condition) {
    throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
  }
}

async function openTab(sendCdp, url) {
  const { result: { targetId } } = await sendCdp('Target.createTarget', { url: 'about:blank' });
  const { result: { sessionId } } = await sendCdp('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params = {}) => sendCdp(method, params, sessionId);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url });
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.result?.exceptionDetails) {
      throw new Error(res.result.exceptionDetails.exception?.description ?? res.result.exceptionDetails.text);
    }
    return res.result?.result?.value;
  };
  const waitFor = async (expression, label, timeoutMs = 10000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        if (await evaluate(expression)) return;
      } catch {
        // page still loading
      }
      await sleep(100);
    }
    throw new Error(`Timed out waiting for ${label}`);
  };
  const activate = () => sendCdp('Target.activateTarget', { targetId });
  const close = () => sendCdp('Target.closeTarget', { targetId });
  return { send, evaluate, waitFor, activate, close };
}

const READY = `(() => { const s = ${STORE}; const p = new URL(location.href).searchParams.get('project');
  return Boolean(s && p && s.getState().project.id === p); })()`;
const projectId = `${STORE}.getState().project.id`;
const addMarker = (label) => `${STORE}.getState().addNode({ type: 'shape', position: { x: 120, y: 120 }, data: { label: ${JSON.stringify(label)}, layoutMode: 'manual' } })`;
const hasMarker = (label) => `Object.values(${STORE}.getState().nodes).some((n) => n.data?.label === ${JSON.stringify(label)})`;
const toastText = `document.body.innerText`;

export async function runStep61MultiTabProjects(sendCdp, mainEvaluate, mainTargetId, mainSessionId, appFileUrl, screenshotsDir) {
  console.log('\n[E2E Step 61] Verifying one project editable in several tabs (#135, ADR-0008)...');

  // Only one tab can be focused in a real browser; make sure no earlier step left the main tab's
  // focus emulated (#157).
  await sendCdp('Emulation.setFocusEmulationEnabled', { enabled: false }, mainSessionId);
  const shared = await mainEvaluate(`new URL(location.href).searchParams.get('project')`);
  assert(shared, 'Main tab URL should carry ?project=<id> after start-up');
  const sharedUrl = `${appFileUrl}?project=${encodeURIComponent(shared)}`;

  // 61-A: two more tabs open the same project, and both are editable (no blocking notice).
  const tabB = await openTab(sendCdp, sharedUrl);
  const tabC = await openTab(sendCdp, sharedUrl);
  await tabB.waitFor(READY, 'tab B to open the shared project');
  await tabC.waitFor(READY, 'tab C to open the shared project');
  assert(
    (await tabB.evaluate(projectId)) === shared && (await tabC.evaluate(projectId)) === shared,
    'Both tabs should show the shared project'
  );
  console.log(`  ✓ Two more tabs opened the same project (${shared}) and both are editable`);

  // 61-B: edit in B, switch to C → C reloads and shows B's edit.
  await tabB.activate();
  await tabB.waitFor('document.hasFocus()', 'tab B to have focus');
  await tabB.evaluate(addMarker('edited-in-tab-B'));
  await tabC.activate();
  await tabC.waitFor(hasMarker('edited-in-tab-B'), "tab C to show tab B's edit after switching", 5000);
  console.log("  ✓ Switching B → C: C reloaded and shows B's edit");

  // 61-C: edit in C, switch back to B → B shows C's edit (and still has its own).
  await tabC.evaluate(addMarker('edited-in-tab-C'));
  await tabB.activate();
  await tabB.waitFor(hasMarker('edited-in-tab-C'), "tab B to show tab C's edit after switching back", 5000);
  assert(await tabB.evaluate(hasMarker('edited-in-tab-B')), 'Tab B should keep its own edit');
  const shot = await tabB.send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(screenshotsDir, '61_same_project_two_tabs.png');
  fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
  console.log(`  ✓ Switching C → B: B shows both edits (screenshot: ${file})`);

  // 61-D: a project deleted in one tab is reported in the other on focus.
  const doomed = await tabB.evaluate(`(async () => {
    const id = ${STORE}.getState().createProject('E2E doomed');
    await new Promise((r) => setTimeout(r, 900)); // saved and adopted by the tab
    return id;
  })()`);
  await tabC.send('Page.navigate', { url: `${appFileUrl}?project=${encodeURIComponent(doomed)}` });
  await tabC.waitFor(`${READY} && ${projectId} === ${JSON.stringify(doomed)}`, 'tab C to open the project to delete');
  await tabB.activate();
  // The project open in a tab can't be deleted there (#124): tab B switches away first.
  await tabB.evaluate(`${STORE}.getState().switchProject(${JSON.stringify(shared)})`);
  await tabB.waitFor(`${READY} && ${projectId} === ${JSON.stringify(shared)}`, 'tab B to switch back');
  const deleted = await tabB.evaluate(`${STORE}.getState().deleteProject(${JSON.stringify(doomed)})`);
  assert(deleted === true, 'Tab B should delete the project it no longer has open');
  await tabC.activate();
  await tabC.waitFor(`${READY} && ${projectId} !== ${JSON.stringify(doomed)}`, 'tab C to leave the deleted project');
  assert(
    (await tabC.evaluate(toastText)).includes('This project was deleted in another tab'),
    'Tab C should say the project was deleted in another tab'
  );
  console.log('  ✓ A project deleted in tab B is reported in tab C on focus, which opens another project');

  await tabB.close();
  await tabC.close();

  // Back to the main tab: it catches up with the edits made elsewhere and resumes auto-save.
  await sendCdp('Target.activateTarget', { targetId: mainTargetId });
  const start = Date.now();
  while (!(await mainEvaluate(hasMarker('edited-in-tab-C'))) && Date.now() - start < 5000) await sleep(100);
  assert(await mainEvaluate(hasMarker('edited-in-tab-C')), 'Main tab should catch up on focus');
  console.log('  ✓ Main tab caught up on focus');
  console.log('  ✓ Step 61 passed');
}
