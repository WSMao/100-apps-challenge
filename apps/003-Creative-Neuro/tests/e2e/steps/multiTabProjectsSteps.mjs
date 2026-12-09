/**
 * E2E Step 61 (#135): one project per tab, `?project=<id>` URLs and the Web Lock hand-over.
 * Opens extra real Chrome tabs next to the main suite tab; the main tab is never closed.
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
  const close = () => sendCdp('Target.closeTarget', { targetId });
  /** Reloads and waits for the *new* document (the old one can still answer right after Page.reload). */
  const reload = async () => {
    const before = await evaluate('performance.timeOrigin');
    await send('Page.reload');
    await waitFor(`performance.timeOrigin !== ${before}`, 'the reloaded document');
  };
  return { send, evaluate, waitFor, close, reload };
}

const READY = `(() => { const s = ${STORE}; const p = new URL(location.href).searchParams.get('project');
  return Boolean(s && p && s.getState().project.id === p); })()`;
const BLOCKED = `Boolean(document.querySelector('[data-testid="project-open-elsewhere"]'))`;
const projectId = `${STORE}.getState().project.id`;
const addMarker = (label) => `${STORE}.getState().addNode({ type: 'shape', position: { x: 120, y: 120 }, data: { label: ${JSON.stringify(label)}, layoutMode: 'manual' } })`;
const hasMarker = (label) => `Object.values(${STORE}.getState().nodes).some((n) => n.data?.label === ${JSON.stringify(label)})`;

export async function runStep61MultiTabProjects(sendCdp, mainEvaluate, appFileUrl, screenshotsDir) {
  console.log('\n[E2E Step 61] Verifying one project per tab with Web Locks (#135)...');

  const mainProject = await mainEvaluate(`new URL(location.href).searchParams.get('project')`);
  assert(mainProject, 'Main tab URL should carry ?project=<id> after start-up');
  console.log(`  ✓ Main tab URL carries its project: ?project=${mainProject}`);

  // 61-A: a second tab without a parameter opens a different, unlocked project.
  const tabB = await openTab(sendCdp, appFileUrl);
  await tabB.waitFor(READY, 'tab B to open a project');
  const projectB = await tabB.evaluate(projectId);
  assert(projectB !== mainProject, 'Tab B must not open the project locked by the main tab', { projectB, mainProject });
  console.log(`  ✓ Tab B opened a different project: ${projectB}`);

  // 61-B: both tabs edit their own project; a reload returns each tab to its project with the edit.
  await tabB.evaluate(addMarker('tab-B-marker'));
  await sleep(900);
  await tabB.reload();
  await tabB.waitFor(READY, 'tab B to reopen after reload');
  assert((await tabB.evaluate(projectId)) === projectB, 'Tab B should reopen its own project after reload');
  assert(await tabB.evaluate(hasMarker('tab-B-marker')), 'Tab B edit should survive the reload');
  console.log('  ✓ Tab B reload returns to its project with its edit');

  // 61-C: a third tab pointed at tab B's project is blocked and does not show it.
  const urlB = `${appFileUrl}?project=${encodeURIComponent(projectB)}`;
  const tabC = await openTab(sendCdp, urlB);
  await tabC.waitFor(BLOCKED, 'tab C to show the open-elsewhere notice');
  const shownWhileBlocked = await tabC.evaluate(`${STORE} ? ${projectId} : null`);
  assert(shownWhileBlocked !== projectB, 'Blocked tab must not load the locked project', { shownWhileBlocked });
  await tabC.send('Page.captureScreenshot', { format: 'png' }).then((res) => {
    const file = path.join(screenshotsDir, '61_project_open_elsewhere.png');
    fs.writeFileSync(file, Buffer.from(res.result.data, 'base64'));
    console.log(`  ✓ Captured blocked-tab screenshot: ${file}`);
  });

  // 61-D: "switch to that tab" posts a focus request the owning tab receives.
  await tabB.evaluate(`(() => { window.__focusRequests = 0; const bc = new BroadcastChannel('creative-neuro-tabs');
    bc.onmessage = (e) => { if (e.data?.type === 'focus-project') window.__focusRequests += 1; }; return true; })()`);
  await tabC.evaluate(`document.querySelector('[data-testid="project-open-elsewhere-switch"]').click()`);
  await tabB.waitFor(`window.__focusRequests > 0`, 'tab B to receive the focus request', 3000);
  console.log('  ✓ "切換到該分頁" sends a focus request to the owning tab');

  // 61-E: closing the owning tab hands the project to the blocked tab, with the latest edit.
  await tabB.close();
  await tabC.waitFor(`!${BLOCKED} && ${READY}`, 'tab C to take over after tab B closes');
  assert((await tabC.evaluate(projectId)) === projectB, 'Tab C should now edit project B');
  assert(await tabC.evaluate(hasMarker('tab-B-marker')), 'Tab C should load the latest saved copy of project B');
  console.log('  ✓ Closing the owning tab hands the project to the waiting tab');

  await tabC.close();
  console.log('  ✓ Step 61 passed');
}
