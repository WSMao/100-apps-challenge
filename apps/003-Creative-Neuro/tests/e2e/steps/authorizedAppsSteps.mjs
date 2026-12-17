/**
 * E2E Steps 180-184 (#333): the authorized AI apps in Settings, with the fake sign-in and the fake consent service of
 * the E2E build (it starts with two authorized apps, "Claude Desktop" and "Notes AI", for the signed-in fake user).
 *  180 Settings lists each authorized app with its name and when it was authorized
 *  181 Revoke asks for confirmation; Cancel leaves the list unchanged
 *  182 confirming removes that app from the list, the other stays
 *  183 with none left the list says so
 *  184 the section and the confirmation are in Traditional Chinese too
 */
import fs from 'node:fs';
import { evalExpr, waitForExpr } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const APP_READY = `${el('creative-neuro-app')}?.getAttribute('data-db-ready') === 'true' && !${el('sign-in-screen')}`;
const LIST_READY = `${el('authorized-apps')}?.getAttribute('data-state') === 'ready'`;
const names = `Array.from(document.querySelectorAll('[data-testid="authorized-app-name"]')).map((n) => n.textContent)`;

export async function runStep180AuthorizedApps(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 180-184] Verifying the authorized AI apps in Settings (#333)...');
  const waitFor = (expression, label, timeoutMs) => waitForExpr(pageSend, expression, label, timeoutMs);
  const click = (testId) => evalExpr(pageSend, `(${el(testId)}.click(), true)`);
  const originalUrl = await evalExpr(pageSend, 'location.href');
  const shot = async (name) => {
    if (!screenshotsDir) return;
    const data = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${screenshotsDir}/${name}.png`, Buffer.from(data.result.data, 'base64'));
  };
  const openSettings = async () => {
    await click('header-settings-btn');
    await waitFor(LIST_READY, 'the authorized apps list');
  };
  const closeSettings = async () => {
    await evalExpr(pageSend, `(${el('settings-language')}.closest('.fixed').click(), true)`);
    await waitFor(`!${el('settings-language')}`, 'Settings to close');
  };
  const chooseLanguage = (value) =>
    evalExpr(pageSend, `(() => { const s = ${el('settings-language')}; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(value)}); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);

  await waitFor(APP_READY, 'the signed-in app');

  // --- 180: the list.
  await openSettings();
  const listed = await evalExpr(pageSend, names);
  assert(JSON.stringify(listed) === JSON.stringify(['Claude Desktop', 'Notes AI']), 'Settings lists the authorized apps by name', listed);
  const dates = await evalExpr(pageSend, `Array.from(document.querySelectorAll('[data-testid="authorized-app-date"]')).map((n) => n.textContent)`);
  assert(dates.every((d) => /Authorized/.test(d) && /2026/.test(d)), 'Each app shows when it was authorized', dates);
  await shot('step180-authorized-apps');
  console.log('  ✓ [180] Settings lists the authorized AI apps with name and date');

  // --- 181: confirmation first.
  await evalExpr(pageSend, `(document.querySelector('[data-client-id="fake-claude-desktop"] [data-testid="authorized-app-revoke"]').click(), true)`);
  await waitFor(`Boolean(${el('revoke-app-dialog')})`, 'the revoke confirmation');
  assert((await evalExpr(pageSend, `${el('revoke-app-dialog')}.textContent`)).includes('Claude Desktop'), 'The confirmation names the app');
  assert(JSON.stringify(await evalExpr(pageSend, names)) === JSON.stringify(['Claude Desktop', 'Notes AI']), 'Nothing is revoked before confirming');
  await shot('step181-revoke-confirm');
  await click('revoke-app-cancel');
  await waitFor(`!${el('revoke-app-dialog')}`, 'the confirmation to close');
  assert(JSON.stringify(await evalExpr(pageSend, names)) === JSON.stringify(['Claude Desktop', 'Notes AI']), 'Cancel leaves the list unchanged');
  console.log('  ✓ [181] Revoke asks first; Cancel changes nothing');

  // --- 182: confirm.
  await evalExpr(pageSend, `(document.querySelector('[data-client-id="fake-claude-desktop"] [data-testid="authorized-app-revoke"]').click(), true)`);
  await waitFor(`Boolean(${el('revoke-app-dialog')})`, 'the revoke confirmation again');
  await click('revoke-app-confirm');
  await waitFor(`!${el('revoke-app-dialog')} && ${names}.length === 1`, 'the revoked app to leave the list');
  assert(JSON.stringify(await evalExpr(pageSend, names)) === JSON.stringify(['Notes AI']), 'Only the revoked app left the list');
  // It stays gone when Settings is opened again (the service, not the screen, forgot it).
  await closeSettings();
  await openSettings();
  assert(JSON.stringify(await evalExpr(pageSend, names)) === JSON.stringify(['Notes AI']), 'The revoked app stays gone after reopening Settings');
  console.log('  ✓ [182] Confirming removes the app from the list');

  // --- 183: empty.
  await evalExpr(pageSend, `(${el('authorized-app-revoke')}.click(), true)`);
  await waitFor(`Boolean(${el('revoke-app-dialog')})`, 'the second confirmation');
  await click('revoke-app-confirm');
  await waitFor(`Boolean(${el('authorized-apps-empty')})`, 'the empty message');
  assert((await evalExpr(pageSend, `${el('authorized-apps-empty')}.textContent`)) === 'No AI app is authorized.', 'The empty list says so');
  await shot('step183-authorized-apps-empty');
  console.log('  ✓ [183] With none left the list says so');

  // --- 184: Traditional Chinese. A reload brings the two fake apps back.
  await pageSend('Page.navigate', { url: originalUrl });
  await waitFor(`document.readyState === 'complete' && ${APP_READY}`, 'the app after the reload');
  await openSettings();
  await chooseLanguage('zh-TW');
  await waitFor(`${el('authorized-apps')}.textContent.includes('已授權的 AI 應用程式')`, 'the Chinese section title');
  const zhDates = await evalExpr(pageSend, `Array.from(document.querySelectorAll('[data-testid="authorized-app-date"]')).map((n) => n.textContent)`);
  assert(zhDates.every((d) => d.startsWith('授權時間：')), 'The date label is Chinese', zhDates);
  assert((await evalExpr(pageSend, `${el('authorized-app-revoke')}.textContent`)) === '撤銷', 'The button is Chinese');
  await click('authorized-app-revoke');
  await waitFor(`Boolean(${el('revoke-app-dialog')})`, 'the Chinese confirmation');
  const zhDialog = await evalExpr(pageSend, `${el('revoke-app-dialog')}.textContent`);
  assert(zhDialog.includes('撤銷') && zhDialog.includes('取消') && /[Cc]laude Desktop/.test(zhDialog), 'The confirmation is Chinese and names the app', zhDialog);
  await shot('step184-revoke-confirm-zh');
  await click('revoke-app-cancel');
  await chooseLanguage('system');
  await waitFor(`${el('authorized-apps')}.textContent.includes('Authorized AI apps')`, 'English again');
  await closeSettings();
  console.log('  ✓ [184] The section and the confirmation are in Traditional Chinese');
}
