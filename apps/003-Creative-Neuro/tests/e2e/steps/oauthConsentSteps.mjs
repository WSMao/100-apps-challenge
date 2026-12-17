/**
 * E2E Steps 175-179 (#330): the authorization consent page, with the fake sign-in and the fake consent service of the E2E build.
 * An AI app's request arrives as `?authorization_id=<id>` (Supabase Auth appends it to the consent path).
 *  175 signed out: the page asks to sign in first and keeps the request; after signing in the consent page shows
 *  176 the consent page says which app asks and where the user goes back to; the normal app is not shown
 *  177 Allow goes back to the AI app's address with the authorization code
 *  178 Deny goes back with access_denied and no code
 *  179 an unknown request shows an error and no buttons; an already-authorized app goes straight back
 * The browser would really leave for the AI app's address, so the page records it (localStorage) instead.
 */
import fs from 'node:fs';
import { evalExpr, waitForExpr } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const APP_READY = `${el('creative-neuro-app')}?.getAttribute('data-db-ready') === 'true' && !${el('sign-in-screen')}`;
const SIGN_IN_SHOWN = `Boolean(${el('sign-in-screen')}) && !${el('creative-neuro-app')}`;
const CONSENT_READY = `${el('oauth-consent')}?.getAttribute('data-state') === 'ready'`;
const SESSION_KEY = 'creative-neuro:fake-session';
const RECORD_KEY = 'creative-neuro:oauth-record-redirect';
const REDIRECTED_KEY = 'creative-neuro:oauth-redirected-to';

export async function runStep175OAuthConsent(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 175-179] Verifying the authorization consent page (#330)...');
  const waitFor = (expression, label, timeoutMs) => waitForExpr(pageSend, expression, label, timeoutMs);
  const click = (testId) => evalExpr(pageSend, `(${el(testId)}.click(), true)`);
  const originalUrl = await evalExpr(pageSend, 'location.href');
  const base = originalUrl.split(/[?#]/)[0];
  const open = async (authorizationId) => {
    await pageSend('Page.navigate', { url: `${base}?authorization_id=${authorizationId}` });
    // The old page is still there until the navigation commits: wait for the new address before looking at the screen.
    await waitFor(`location.search === '?authorization_id=${authorizationId}' && document.readyState !== 'loading'`, 'the authorization link to load');
  };
  const redirectedTo = () => evalExpr(pageSend, `localStorage.getItem('${REDIRECTED_KEY}')`);
  const cleanKeys = () => evalExpr(pageSend, `(localStorage.removeItem('${REDIRECTED_KEY}'), true)`);

  // Start signed out, and make the page record where it would navigate to.
  await evalExpr(pageSend, `(localStorage.setItem('${RECORD_KEY}', '1'), localStorage.removeItem('${REDIRECTED_KEY}'), localStorage.removeItem('${SESSION_KEY}'), true)`);

  // --- 175: signed out -> sign in first, the request survives the sign-in.
  await open('fake-auth-1');
  await waitFor(SIGN_IN_SHOWN, 'the sign-in screen for a signed-out visitor');
  assert(await evalExpr(pageSend, `Boolean(${el('sign-in-hint')}) && ${el('sign-in-hint')}.textContent.length > 0`), 'The sign-in screen says an AI app is waiting for authorization');
  assert(!(await evalExpr(pageSend, `Boolean(${el('oauth-consent')})`)), 'No authorization is possible before signing in');
  // The fake sign-in shows the signed-in page and THEN reloads at the same address: wait for the reloaded page
  // (the marker is gone), not for the page that is about to be replaced.
  await evalExpr(pageSend, '(window.__beforeSignInReload = true, true)');
  await click('sign-in-google');
  await waitFor(`window.__beforeSignInReload === undefined && ${CONSENT_READY}`, 'the consent page after signing in and the reload');
  assert((await evalExpr(pageSend, 'location.search')) === '?authorization_id=fake-auth-1', 'Signing in comes back to the authorization request');
  console.log('  ✓ [175] Signed out: asked to sign in first, then the consent page shows for the same request');

  // --- 176: who asks, where the user goes back to.
  assert((await evalExpr(pageSend, `${el('oauth-consent-client')}.textContent`)).includes('Fake MCP client'), 'The page names the app that asks');
  assert((await evalExpr(pageSend, `${el('oauth-consent-redirect')}.textContent`)) === 'https://client.example/callback', 'The page shows where the user goes back to');
  assert(await evalExpr(pageSend, `Boolean(${el('oauth-consent-allow')}) && Boolean(${el('oauth-consent-deny')})`), 'Allow and Deny are offered');
  assert(!(await evalExpr(pageSend, `Boolean(${el('creative-neuro-app')})`)), 'The normal app is not shown on the consent page');
  if (screenshotsDir) {
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${screenshotsDir}/step176-oauth-consent.png`, Buffer.from(shot.result.data, 'base64'));
  }
  console.log('  ✓ [176] The consent page names the app and where the user goes back to');

  // --- 177: Allow.
  await click('oauth-consent-allow');
  await waitFor(`Boolean(localStorage.getItem('${REDIRECTED_KEY}'))`, 'the navigation back to the AI app');
  assert((await redirectedTo()) === 'https://client.example/callback?code=fake-code', 'Allow goes back with the authorization code', await redirectedTo());
  assert((await evalExpr(pageSend, `${el('oauth-consent')}.getAttribute('data-state')`)) === 'redirecting', 'The page says it is going back');
  console.log('  ✓ [177] Allow goes back to the AI app with the authorization code');

  // --- 178: Deny.
  await cleanKeys();
  await open('fake-auth-2');
  await waitFor(CONSENT_READY, 'the consent page for a second request');
  await click('oauth-consent-deny');
  await waitFor(`Boolean(localStorage.getItem('${REDIRECTED_KEY}'))`, 'the navigation back after denying');
  const denied = await redirectedTo();
  assert(denied === 'https://client.example/callback?error=access_denied' && !denied.includes('code='), 'Deny goes back with access_denied and no code', denied);
  console.log('  ✓ [178] Deny goes back to the AI app with access_denied');

  // --- 179: unknown request; already authorized.
  await cleanKeys();
  await open('does-not-exist');
  await waitFor(`${el('oauth-consent')}?.getAttribute('data-state') === 'error'`, 'the error for an unknown request');
  assert(!(await evalExpr(pageSend, `Boolean(${el('oauth-consent-allow')})`)), 'An unknown request offers nothing to allow');
  assert((await redirectedTo()) === null, 'An unknown request goes nowhere');
  await open('fake-auth-already-1');
  await waitFor(`Boolean(localStorage.getItem('${REDIRECTED_KEY}'))`, 'the direct return for an already authorized app');
  assert((await redirectedTo()) === 'https://client.example/callback?code=fake-code-again', 'An already authorized app goes straight back', await redirectedTo());
  console.log('  ✓ [179] Unknown request: error and nowhere to go; already authorized: straight back');

  // Back to the normal app.
  await evalExpr(pageSend, `(localStorage.removeItem('${RECORD_KEY}'), localStorage.removeItem('${REDIRECTED_KEY}'), true)`);
  await pageSend('Page.navigate', { url: originalUrl });
  await waitFor(APP_READY, 'the app after the consent steps');
}
