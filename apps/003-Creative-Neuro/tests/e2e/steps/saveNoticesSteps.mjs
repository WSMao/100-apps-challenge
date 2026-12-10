/**
 * E2E Step 64 (#127): saving problems are shown to the user.
 * A. A real IndexedDB write failing with QuotaExceededError shows a notice that clears on the next
 *    successful save.
 * B. A tab where the browser offers no IndexedDB shows a persistent, dismissible warning that comes
 *    back after a reload.
 */

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

async function evaluate(send, expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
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

const notice = (id) => `document.querySelector('[data-testid="save-notice-${id}"]')`;
const addPage = (title) => `(${STORE}.getState().addPage(${JSON.stringify(title)}), true)`;

export async function runStep64SaveNotices(sendCdp, pageSend, appFileUrl) {
  console.log('\n[E2E Step 64] Verifying notices for saving problems (#127)...');

  // A. Storage full: make real IndexedDB writes fail, then recover.
  await evaluate(pageSend, `(() => {
    window.__realPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); };
    return true;
  })()`);
  await evaluate(pageSend, addPage('E2E edit while storage is full'));
  await waitFor(pageSend, `Boolean(${notice('save-failed')})`, 'the save-failed notice');
  const text = await evaluate(pageSend, `${notice('save-failed')}.textContent`);
  assert(text.includes('storage is full') && text.includes('⌘S'), 'Notice should explain the full storage and offer ⌘S', text);
  console.log('  ✓ A failed IndexedDB write (storage full) shows a notice offering ⌘S');

  await evaluate(pageSend, `(IDBObjectStore.prototype.put = window.__realPut, true)`);
  await evaluate(pageSend, addPage('E2E edit after storage recovered'));
  await waitFor(pageSend, `!${notice('save-failed')}`, 'the notice to clear after a successful save');
  console.log('  ✓ The notice clears on the next successful save');

  // B. No IndexedDB at all: a fresh tab where the API is missing before the app loads.
  const { result: { targetId } } = await sendCdp('Target.createTarget', { url: 'about:blank' });
  const { result: { sessionId } } = await sendCdp('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params = {}) => sendCdp(method, params, sessionId);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true });`,
  });
  await send('Page.navigate', { url: appFileUrl });
  await waitFor(send, `Boolean(${notice('unavailable')})`, 'the unavailable-storage warning', 10000);
  const warning = await evaluate(send, `${notice('unavailable')}.textContent`);
  assert(warning.includes('This browser cannot keep projects'), 'Warning should say projects cannot be kept', warning);
  console.log('  ✓ Without IndexedDB the app warns that projects cannot be kept');

  await evaluate(send, `(document.querySelector('[data-testid="save-notice-dismiss-unavailable"]').click(), true)`);
  await waitFor(send, `!${notice('unavailable')}`, 'the warning to be dismissed');
  const before = await evaluate(send, 'performance.timeOrigin');
  await send('Page.reload');
  await waitFor(send, `performance.timeOrigin !== ${before}`, 'the reloaded document');
  await waitFor(send, `Boolean(${notice('unavailable')})`, 'the warning to come back after reload', 10000);
  console.log('  ✓ The warning can be dismissed and comes back after a reload');

  await sendCdp('Target.closeTarget', { targetId });
  console.log('  ✓ Step 64 passed');
}
