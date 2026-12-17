/**
 * E2E Step 105 (#318): the AI proxy only serves signed-in requests.
 * The browser has no real `/api/ai` here, so `fetch` answers like the proxy does:
 * - Every AI request (the chat, and the panel's status check) carries `Authorization: Bearer <token>` of
 *   the signed-in (fake) user.
 * - When the proxy answers 401 `unauthorized`, the chat and the panel's setup check say "sign in again"
 *   instead of a generic error or the .env.local setup steps.
 */
import { dispatchKey, evalExpr, waitForExpr } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const panelOpen = `Boolean(${el('ai-chat-panel')})`;
const noticeCount = `document.querySelectorAll('[data-testid="ai-chat-end-notice"]').length`;

async function openPanel(pageSend) {
  if (!(await evalExpr(pageSend, panelOpen))) await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
  await waitForExpr(pageSend, panelOpen, 'the AI chat panel to open');
}

export async function runStep105AiProxyAuth(pageSend) {
  console.log('\n[E2E Step 105] Verifying AI requests carry the sign-in and 401 asks to sign in again (#318)...');
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setModel(null), true)`);
  await evalExpr(pageSend, `(() => {
    window.__e2eRealFetch = window.fetch;
    window.__e2eAiCalls = [];
    window.fetch = async (url, init) => {
      if (!String(url).includes('/api/ai')) return window.__e2eRealFetch(url, init);
      window.__e2eAiCalls.push({ url: String(url), authorization: new Headers(init?.headers).get('authorization') });
      return new Response(JSON.stringify({ error: { code: 'unauthorized', message: 'Sign in again.' } }),
        { status: 401, headers: { 'content-type': 'application/json' } });
    };
    return true;
  })()`);
  try {
    // The panel's setup check (GET /api/ai/status) runs each time the panel opens.
    if (await evalExpr(pageSend, panelOpen)) {
      await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
      await waitForExpr(pageSend, `!(${panelOpen})`, 'the AI chat panel to close');
    }
    await openPanel(pageSend);
    await waitForExpr(pageSend, `${el('ai-chat-setup-check')}?.dataset.problem === 'unauthorized'`, 'the sign-in-again setup check');
    const check = await evalExpr(pageSend, `({ text: ${el('ai-chat-setup-check')}.textContent, steps: Boolean(${el('ai-chat-setup-check')}.querySelector('li, ol, ul')) })`);
    assert(/sign in again/i.test(check.text) && !check.steps, 'The status check says to sign in again, without setup steps', check);

    // A chat message.
    const before = await evalExpr(pageSend, noticeCount);
    await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
    await pageSend('Input.insertText', { text: 'add a rectangle' });
    await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
    await waitForExpr(pageSend, `${noticeCount} > ${before}`, 'the end notice');
    const notice = await evalExpr(pageSend, `(() => {
      const n = [...document.querySelectorAll('[data-testid="ai-chat-end-notice"]')].at(-1);
      return { tone: n.dataset.tone, text: n.textContent, hint: n.querySelector('[data-testid="ai-chat-setup-hint"]')?.textContent ?? null };
    })()`);
    assert(notice.tone === 'error' && /sign in again/i.test(notice.text) && notice.hint === null, 'The chat asks to sign in again', notice);

    const calls = await evalExpr(pageSend, `JSON.stringify(window.__e2eAiCalls)`);
    const parsed = JSON.parse(calls);
    const status = parsed.find((c) => c.url.endsWith('/api/ai/status'));
    const chat = parsed.find((c) => c.url.endsWith('/api/ai'));
    assert(status?.authorization === 'Bearer fake-access-token', 'The status check carries the sign-in token', parsed);
    assert(chat?.authorization === 'Bearer fake-access-token', 'The chat request carries the sign-in token', parsed);
    console.log('  ✓ AI requests carry the sign-in token; a 401 shows "sign in again" in the chat and the setup check');
  } finally {
    await evalExpr(pageSend, `(window.fetch = window.__e2eRealFetch, delete window.__e2eRealFetch, delete window.__e2eAiCalls, true)`);
  }
}
