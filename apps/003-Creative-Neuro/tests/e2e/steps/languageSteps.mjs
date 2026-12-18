/**
 * E2E Step 72 (#189): Settings → Language switches the interface to Traditional Chinese right away
 * (no reload), new objects get Chinese default names (#198), the choice survives a reload, and
 * "Same as browser" goes back to English here.
 */

import path from 'node:path';
import fs from 'node:fs';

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
const choose = (value) => `(() => {
  const select = ${el('settings-language')};
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, ${JSON.stringify(value)});
  select.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
})()`;
const exportText = `${el('export-modal-trigger-btn')}?.textContent.trim()`;

async function openSettings(send) {
  await evaluate(send, `(${el('header-settings-btn')}.click(), true)`);
  await waitFor(send, `Boolean(${el('settings-language')})`, 'the language setting');
}

export async function runStep72Language(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 72] Verifying the interface language switch (#189)...');
  assert((await evaluate(pageSend, exportText)) === 'Export', 'The browser is English, so the interface starts in English');

  await openSettings(pageSend);
  await evaluate(pageSend, choose('zh-TW'));
  await waitFor(pageSend, `${exportText} === '匯出'`, 'the header to switch to Traditional Chinese');
  assert((await evaluate(pageSend, 'document.documentElement.lang')) === 'zh-TW', '<html lang> follows the language');
  const tabsZh = await evaluate(pageSend, `[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '一般與主題')`);
  assert(tabsZh, 'The open Settings window itself is translated at once');
  console.log('  ✓ Choosing 繁體中文 translates the interface immediately (including the open Settings window)');

  // #198: objects the engine creates are named in the interface language.
  const spawned = await evaluate(pageSend, `(() => {
    const store = window.__CREATIVE_NEURO_STORE__;
    const id = store.getState().spawnNodeForLastCreatedType({ x: 200, y: 200 });
    const node = store.getState().nodes[id];
    store.getState().deleteNodes([id]);
    return { type: node?.type, label: node?.data?.label, title: node?.data?.title };
  })()`);
  const english = ['New Idea', 'New Node', 'Text Note', 'New Frame', 'Container Group', 'Image', 'Untitled', 'Untitled Diagram'];
  assert(spawned.label && !english.includes(spawned.label) && !english.includes(spawned.title), 'A new object gets a Traditional Chinese name', spawned);
  console.log(`  ✓ A new ${spawned.type} is named "${spawned.title || spawned.label}"`);

  // A look at the Workspace window in Traditional Chinese.
  await evaluate(pageSend, `(document.querySelector('[data-testid="settings-language"]').closest('.fixed').click(), true)`);
  await evaluate(pageSend, `(${el('top-left-logo-btn')}.click(), true)`);
  await waitFor(pageSend, `Boolean(${el('menu-workspace-btn')})`, 'the logo menu');
  await evaluate(pageSend, `(${el('menu-workspace-btn')}.click(), true)`);
  await waitFor(pageSend, `Boolean(document.querySelector('li[data-row-key]'))`, 'the Workspace rows');
  await sleep(300);
  const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(screenshotsDir, '72_workspace_zh_tw.png'), Buffer.from(shot.result.data, 'base64'));
  await evaluate(pageSend, `(${el('workspace-projects-modal')}.parentElement.click(), true)`);

  const origin = await evaluate(pageSend, 'performance.timeOrigin');
  await pageSend('Page.reload', {});
  await waitFor(pageSend, `performance.timeOrigin !== ${origin}`, 'the reload', 10000);
  await waitFor(pageSend, `${exportText} === '匯出'`, 'the remembered language after reload', 10000);
  console.log('  ✓ The choice is remembered after a reload');

  await openSettings(pageSend);
  await evaluate(pageSend, choose('system'));
  await waitFor(pageSend, `${exportText} === 'Export'`, 'English again (the browser is English)');
  await evaluate(pageSend, `(document.querySelector('[data-testid="settings-language"]').closest('.fixed').click(), true)`);
  console.log('  ✓ "Same as browser" follows the browser language again');
  console.log('  ✓ Step 72 passed');
}
