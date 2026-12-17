/**
 * E2E Step 104 (#317): sign-in, with the fake sign-in of the E2E build (no network). Signed out shows
 * only the Google sign-in; signing in comes back to the link that was opened (?project=<id>); the
 * sign-in survives a reload; signing out in one tab signs out the other tabs.
 */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const SIGN_IN_SHOWN = `Boolean(${el('sign-in-screen')}) && !${el('creative-neuro-app')}`;
const APP_READY = `${el('creative-neuro-app')}?.getAttribute('data-db-ready') === 'true' && !${el('sign-in-screen')}`;

function makeTab(send) {
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (res.result?.exceptionDetails) {
      throw new Error(res.result.exceptionDetails.exception?.description ?? res.result.exceptionDetails.text);
    }
    return res.result?.result?.value;
  };
  const waitFor = async (expression, label, timeoutMs = 10000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await evaluate(expression).catch(() => false)) return;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for ${label}`);
  };
  return { evaluate, waitFor };
}

export async function runStep104SignIn(sendCdp, pageSend, screenshotsDir) {
  console.log('\n[E2E Step 104] Verifying Google sign-in with the fake sign-in (#317)...');
  const main = makeTab(pageSend);
  await main.waitFor(APP_READY, 'the app to be open and signed in');
  const link = await main.evaluate('location.href');
  const projectId = new URL(link).searchParams.get('project');
  assert(projectId, 'The open link carries ?project=<id>', link);

  // Signed in: the account shows in Settings.
  await main.evaluate(`(${el('header-settings-btn')}.click(), true)`);
  await main.waitFor(`Boolean(${el('settings-sign-out')})`, 'the sign-out button in Settings');
  assert((await main.evaluate(`${el('settings-account-email')}.textContent`)).includes('@'), 'Settings shows the account');
  console.log('  ✓ Signed in: the app is open and Settings shows the account');

  // A second tab on the same link.
  const { result: { targetId } } = await sendCdp('Target.createTarget', { url: 'about:blank' });
  const { result: { sessionId } } = await sendCdp('Target.attachToTarget', { targetId, flatten: true });
  const other = makeTab((method, params = {}) => sendCdp(method, params, sessionId));
  await sendCdp('Page.enable', {}, sessionId);
  await sendCdp('Runtime.enable', {}, sessionId);
  await sendCdp('Page.navigate', { url: link }, sessionId);
  await other.waitFor(APP_READY, 'the second tab to open the link signed in');

  // Sign out: this tab and the other tab both show only the sign-in screen.
  await main.evaluate(`(${el('settings-sign-out')}.click(), true)`);
  await main.waitFor(SIGN_IN_SHOWN, 'the sign-in screen after signing out');
  await other.waitFor(SIGN_IN_SHOWN, 'the other tab to sign out too');
  const onlyGoogle = await main.evaluate(`document.querySelectorAll('[data-testid="sign-in-screen"] button').length`);
  assert(onlyGoogle === 1, 'The sign-in screen offers only "Sign in with Google"', onlyGoogle);
  assert((await main.evaluate(`${el('sign-in-google')}.textContent`)).length > 0, 'The sign-in button has a label');
  console.log('  ✓ Signed out here and in the other tab: only the Google sign-in is shown');
  await sendCdp('Target.closeTarget', { targetId });

  // Still signed out after a reload.
  await pageSend('Page.navigate', { url: link });
  await main.waitFor(SIGN_IN_SHOWN, 'the sign-in screen after a reload while signed out');

  // Sign in: back at the same link, with the same project open.
  await main.evaluate(`(${el('sign-in-google')}.click(), true)`);
  await main.waitFor(APP_READY, 'the app after signing in');
  assert((await main.evaluate('location.href')) === link, 'Signing in comes back to the link that was opened');
  assert(
    (await main.evaluate('window.__CREATIVE_NEURO_STORE__.getState().project.id')) === projectId,
    'The linked project is the one open after signing in'
  );
  console.log(`  ✓ Signed in again: back at ${link.replace(/^.*\//, '')} with the same project open`);

  // The sign-in is remembered across a reload.
  await pageSend('Page.navigate', { url: link });
  await main.waitFor(APP_READY, 'the app after a reload while signed in');
  console.log('  ✓ A reload keeps the sign-in');
}
