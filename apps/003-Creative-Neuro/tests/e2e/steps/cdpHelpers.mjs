/**
 * Shared CDP input and DOM assertion helpers for Creative-Neuro E2E suite.
 */

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Why a `Runtime.evaluate` reply failed, or null. `pageSend` resolves to the whole CDP message, so a
 * thrown exception is at `result.exceptionDetails` and a protocol error (e.g. the page navigated
 * mid-call) at `error`. Checking `res.exceptionDetails` (as this helper once did) never fires and
 * turns every failure into `undefined` (#212).
 */
export function cdpFailure(res) {
  if (res?.error) return `CDP error: ${res.error.message ?? JSON.stringify(res.error)}`;
  const details = res?.result?.exceptionDetails;
  if (details) return `CDP Runtime.evaluate exception: ${details.exception?.description || details.text || JSON.stringify(details)}`;
  return null;
}

/** Throws `label: <why>` when a `Runtime.evaluate` reply failed. */
export function assertCdpOk(res, label) {
  const failure = cdpFailure(res);
  if (failure) throw new Error(`${label}: ${failure}`);
}

export async function evalExpr(pageSend, expression) {
  const res = await pageSend('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  const failure = cdpFailure(res);
  if (failure) throw new Error(failure);
  return res.result?.result?.value;
}

/**
 * Polls `expression` until it is truthy and returns its value; throws after `timeoutMs`. Use instead
 * of a fixed sleep before reading the result of async work (IndexedDB, a reset, a project switch).
 * Errors while polling (a navigating page) are retried and reported on timeout.
 */
export async function waitForExpr(pageSend, expression, label, timeoutMs = 8000) {
  const start = Date.now();
  let lastError = null;
  while (Date.now() - start < timeoutMs) {
    try {
      const value = await evalExpr(pageSend, expression);
      if (value) return value;
      lastError = null;
    } catch (error) {
      lastError = error; // e.g. the page is navigating; try again
    }
    await sleep(100);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}${lastError ? ` (last error: ${lastError.message})` : ''}`);
}

/**
 * One browser tab as `{ evaluate, waitFor, click }` over its CDP `send(method, params)`: the main page (`pageSend`) or a tab opened
 * with `Target.createTarget` (a session-bound `send`). One place for what the steps of several tickets used to copy.
 */
export function makeTab(send) {
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    const failure = cdpFailure(res);
    if (failure) throw new Error(failure);
    return res.result?.result?.value;
  };
  /** Polls until the expression is truthy; a failing evaluation (page navigating) counts as "not yet". */
  const waitFor = async (expression, label, timeoutMs = 10000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await evaluate(expression).catch(() => false)) return;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for ${label}`);
  };
  const click = (testId) => evaluate(`(document.querySelector('[data-testid="${testId}"]').click(), true)`);
  return { evaluate, waitFor, click, sleep };
}

/**
 * Page expression: the project record IndexedDB holds for the open project, or null. Lets a step
 * wait until auto-save has written a change instead of sleeping a fixed time before a reload.
 */
export const storedProjectExpr = `(async () => {
  const id = window.__CREATIVE_NEURO_STORE__.getState().project.id;
  return await new Promise((resolve) => {
    const open = indexedDB.open('CreativeNeuroDB');
    open.onsuccess = () => {
      const get = open.result.transaction('projects').objectStore('projects').get(id);
      get.onsuccess = () => { resolve(get.result ?? null); open.result.close(); };
      get.onerror = () => { resolve(null); open.result.close(); };
    };
    open.onerror = () => resolve(null);
  });
})()`;

/** Reloads the page and waits until the new document has its store and `readyExpression` holds. */
export async function reloadAndWait(pageSend, readyExpression, label, timeoutMs = 20000) {
  const origin = await evalExpr(pageSend, 'performance.timeOrigin');
  await pageSend('Page.reload', {});
  await waitForExpr(pageSend, `performance.timeOrigin !== ${origin} && Boolean(window.__CREATIVE_NEURO_STORE__) && (${readyExpression})`, label, timeoutMs);
}

export async function dispatchKey(pageSend, { key, code, keyCode, modifiers = 0, text = undefined }) {
  await pageSend('Input.dispatchKeyEvent', {
    type: text ? 'keyDown' : 'rawKeyDown',
    key,
    code: code || key,
    windowsVirtualKeyCode: keyCode,
    modifiers,
    ...(text ? { text } : {}),
  });
  await pageSend('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code: code || key,
    windowsVirtualKeyCode: keyCode,
    modifiers,
  });
}

export async function pressModKey(pageSend, key, keyCode, shift = false) {
  // On macOS Chrome CDP, Meta = 4; Ctrl = 2. ShortcutsHandler checks e.metaKey || e.ctrlKey.
  const modifiers = 4 | (shift ? 8 : 0);
  await dispatchKey(pageSend, {
    key,
    code: `Key${key.toUpperCase()}`,
    keyCode,
    modifiers,
  });
}

export async function dragMouse(pageSend, { startX, startY, endX, endY, button = 'left', steps = 10, stepDelayMs = 20 }) {
  const buttons = button === 'right' ? 2 : 1;
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: Math.round(startX),
    y: Math.round(startY),
    button: 'none',
    buttons: 0,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: Math.round(startX),
    y: Math.round(startY),
    button,
    buttons,
    clickCount: 1,
  });
  await sleep(30);
  for (let i = 1; i <= steps; i++) {
    const mx = Math.round(startX + ((endX - startX) * i) / steps);
    const my = Math.round(startY + ((endY - startY) * i) / steps);
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: mx,
      y: my,
      button,
      buttons,
    });
    await sleep(stepDelayMs);
  }
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: Math.round(endX),
    y: Math.round(endY),
    button,
    buttons: 0,
  });
  await sleep(100);
}

export async function clickAt(pageSend, x, y, button = 'left', clickCount = 1) {
  const buttons = button === 'right' ? 2 : 1;
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: Math.round(x),
    y: Math.round(y),
    button: 'none',
    buttons: 0,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: Math.round(x),
    y: Math.round(y),
    button,
    buttons,
    clickCount,
  });
  await sleep(30);
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: Math.round(x),
    y: Math.round(y),
    button,
    buttons: 0,
    clickCount,
  });
  await sleep(80);
}

export async function dblClickAt(pageSend, x, y) {
  await clickAt(pageSend, x, y, 'left', 1);
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: Math.round(x),
    y: Math.round(y),
    button: 'left',
    buttons: 1,
    clickCount: 2,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: Math.round(x),
    y: Math.round(y),
    button: 'left',
    buttons: 0,
    clickCount: 2,
  });
  await sleep(120);
}
