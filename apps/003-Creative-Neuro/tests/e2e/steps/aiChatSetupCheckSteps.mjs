/**
 * E2E Step 81 (#249 review, D1): when the AI chat panel opens it asks the AI proxy
 * (`GET /api/ai/status`, no Gemini call) whether a Key is set, and says up front when the AI is not
 * set up, with the `.env.local` steps. Checked again on every reopen. Zero Console errors.
 * - The E2E build runs from file:// with no proxy → the proxy-unreachable hint.
 * - `fetch` answering as the proxy does without a Key (`{ configured: false }`) → the no-Key hint.
 * - `{ configured: true }` → no hint.
 */
import path from 'node:path';
import fs from 'node:fs';
import { evalExpr, waitForExpr, sleep } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const panelOpen = `Boolean(${el('ai-chat-panel')})`;
const hint = `(() => {
  const n = ${el('ai-chat-setup-check')};
  return n && { problem: n.dataset.problem, text: n.textContent, steps: n.querySelectorAll('[data-testid="ai-chat-setup-hint"] li').length };
})()`;

async function reopen(pageSend) {
  if (await evalExpr(pageSend, panelOpen)) {
    await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
    await waitForExpr(pageSend, `!${panelOpen}`, 'the panel to close');
  }
  await evalExpr(pageSend, `(window.__e2eStatusChecks = 0, ${el('header-ai-chat-btn')}.click(), true)`);
  await waitForExpr(pageSend, panelOpen, 'the panel to open');
}

/** Makes `fetch` answer the status check as the proxy would; counts the checks. */
async function fakeStatus(pageSend, configured) {
  await evalExpr(pageSend, `(() => {
    window.__e2eRealFetch ??= window.fetch;
    window.fetch = async (url, init) => {
      if (String(url).endsWith('/api/ai/status')) {
        window.__e2eStatusChecks++;
        return new Response(JSON.stringify({ configured: ${configured} }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return window.__e2eRealFetch(url, init);
    };
    return true;
  })()`);
}

export async function runStep81AiChatSetupCheck(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 81] Verifying the AI setup check when the chat panel opens (#249 review)...');

  // 1. No proxy (file:// build): the proxy-unreachable hint with every setup step.
  await reopen(pageSend);
  await waitForExpr(pageSend, `Boolean(${el('ai-chat-setup-check')})`, 'the setup hint without an AI proxy');
  const unreachable = await evalExpr(pageSend, hint);
  assert(unreachable.problem === 'proxy-unreachable' && unreachable.text.includes('.env.local') && unreachable.steps === 3,
    'No AI proxy: the hint says so, with the .env.local setup', unreachable);
  console.log('  ✓ No AI proxy: the panel says so on open, with the .env.local setup');
  if (screenshotsDir) {
    await sleep(200);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '81_ai_chat_setup_check.png'), Buffer.from(shot.result.data, 'base64'));
  }

  try {
    // 2. The proxy has no Key: the no-Key hint, checked again on reopen.
    await fakeStatus(pageSend, false);
    await reopen(pageSend);
    await waitForExpr(pageSend, `${el('ai-chat-setup-check')}?.dataset.problem === 'no-key'`, 'the no-Key hint');
    const noKey = await evalExpr(pageSend, `({ ...${hint}, checks: window.__e2eStatusChecks })`);
    assert(/no Gemini API Key/i.test(noKey.text) && noKey.steps === 3 && noKey.checks >= 1, 'No Key: the hint and the setup steps', noKey);
    console.log('  ✓ No Key: the reopened panel checks again and shows the no-Key hint');

    // 3. A Key is set: no hint.
    await fakeStatus(pageSend, true);
    await reopen(pageSend);
    await waitForExpr(pageSend, `window.__e2eStatusChecks >= 1`, 'the status check on reopen');
    await sleep(100);
    assert((await evalExpr(pageSend, hint)) === null, 'A configured AI shows no setup hint');
    console.log('  ✓ Key set: no setup hint');
  } finally {
    await evalExpr(pageSend, `(window.fetch = window.__e2eRealFetch ?? window.fetch, delete window.__e2eRealFetch, delete window.__e2eStatusChecks, true)`);
  }

  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
  await waitForExpr(pageSend, `!${panelOpen}`, 'the panel to close');
}
