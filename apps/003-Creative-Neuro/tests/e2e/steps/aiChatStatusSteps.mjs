/**
 * E2E Step 77 (#268, spec #249): AI chat status, Stop and error messages, with zero Console errors.
 * - The real Gemini chat model with the E2E build's missing `/api/ai` → "proxy unreachable" and the
 *   `.env.local` setup steps.
 * - The real Gemini chat model with `fetch` answering as the AI proxy does without a Key → the
 *   no-Key message and the same setup steps.
 * - A fake model that waits: the status says Thinking, Stop ends the response, Send comes back.
 * - A fake model with one tool batch: "Editing the canvas…" is painted (sampled per animation frame).
 */
import path from 'node:path';
import fs from 'node:fs';
import { dispatchKey, evalExpr, waitForExpr, sleep } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const panelOpen = `Boolean(${el('ai-chat-panel')})`;
const lastNotice = `[...document.querySelectorAll('[data-testid="ai-chat-end-notice"]')].at(-1)`;
const noticeCount = `document.querySelectorAll('[data-testid="ai-chat-end-notice"]').length`;

async function send(pageSend, text) {
  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text });
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
}

async function sendAndReadNotice(pageSend, text) {
  const before = await evalExpr(pageSend, noticeCount);
  await send(pageSend, text);
  await waitForExpr(pageSend, `${noticeCount} > ${before}`, `the end notice for "${text}"`);
  return evalExpr(pageSend, `(() => {
    const n = ${lastNotice};
    return { tone: n.dataset.tone, text: n.textContent, hint: n.querySelector('[data-testid="ai-chat-setup-hint"]')?.textContent ?? null,
      role: n.getAttribute('role') };
  })()`);
}

export async function runStep77AiChatStatus(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 77] Verifying AI chat status, Stop and error messages (#268)...');
  const canvasBefore = await evalExpr(pageSend, `JSON.stringify(Object.keys(window.__CREATIVE_NEURO_STORE__.getState().nodes).sort())`);
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setModel(null), true)`);
  if (!(await evalExpr(pageSend, panelOpen))) await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
  await waitForExpr(pageSend, panelOpen, 'the AI chat panel to open');

  // 1. The real model, no AI proxy in the E2E build: unreachable, with the setup steps.
  const unreachable = await sendAndReadNotice(pageSend, 'add a rectangle');
  assert(unreachable.tone === 'error' && unreachable.role === 'alert', 'Unreachable proxy is an error', unreachable);
  assert(/AI proxy/.test(unreachable.text), 'Says the AI proxy cannot be reached', unreachable);
  assert(unreachable.hint?.includes('.env.local') && unreachable.hint.includes('GEMINI_API_KEY='), 'Shows the .env.local setup', unreachable);
  console.log('  ✓ No AI proxy: the panel explains it and the .env.local setup');

  // 2. The AI proxy answers "no Key" (as /api/ai does without GEMINI_API_KEY).
  await evalExpr(pageSend, `(() => {
    window.__e2eRealFetch = window.fetch;
    window.fetch = async (url, init) => String(url).includes('/api/ai')
      ? new Response(JSON.stringify({ error: { code: 'no-key', message: 'The AI proxy has no Gemini API Key.' } }),
          { status: 503, headers: { 'content-type': 'application/json' } })
      : window.__e2eRealFetch(url, init);
    return true;
  })()`);
  let noKey;
  try {
    noKey = await sendAndReadNotice(pageSend, 'add a circle');
  } finally {
    await evalExpr(pageSend, `(window.fetch = window.__e2eRealFetch, delete window.__e2eRealFetch, true)`);
  }
  assert(noKey.tone === 'error' && /no Gemini API Key/i.test(noKey.text), 'Says the AI proxy has no Key', noKey);
  assert(noKey.hint?.includes('.env.local') && /restart/i.test(noKey.hint), 'Shows the .env.local setup and the restart', noKey);
  console.log('  ✓ No Key: the panel explains the cause and the .env.local setup');
  if (screenshotsDir) {
    await sleep(200);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '77_ai_chat_no_key_hint.png'), Buffer.from(shot.result.data, 'base64'));
  }

  const canvasAfter = await evalExpr(pageSend, `JSON.stringify(Object.keys(window.__CREATIVE_NEURO_STORE__.getState().nodes).sort())`);
  assert(canvasAfter === canvasBefore, 'Failed responses leave the canvas as it was');

  // 3. Thinking status and Stop, with a fake model that waits until it is stopped.
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setModel({
    calls: 0,
    generate(request, { signal } = {}) {
      this.calls++;
      return new Promise((resolve, reject) => signal?.addEventListener('abort', () => reject(new DOMException('stopped', 'AbortError'))));
    },
  }), true)`);
  const before = await evalExpr(pageSend, noticeCount);
  await send(pageSend, 'think for a long time');
  await waitForExpr(pageSend, `Boolean(${el('ai-chat-stop-btn')})`, 'the Stop button while the AI works');
  const running = await evalExpr(pageSend, `({ status: ${el('ai-chat-status')}?.textContent, send: Boolean(${el('ai-chat-send-btn')}) })`);
  assert(running.status === 'Thinking…' && !running.send, 'Shows Thinking and Stop instead of Send', running);
  await evalExpr(pageSend, `(${el('ai-chat-stop-btn')}.click(), true)`);
  await waitForExpr(pageSend, `${noticeCount} > ${before} && !${el('ai-chat-status')} && Boolean(${el('ai-chat-send-btn')})`, 'the response to stop');
  const stopped = await evalExpr(pageSend, `({ tone: ${lastNotice}.dataset.tone, text: ${lastNotice}.textContent })`);
  assert(stopped.tone === 'info' && stopped.text === 'Stopped.', 'Says the response stopped', stopped);
  console.log('  ✓ Thinking status, then Stop ends the response and Send comes back');

  // 4. "Editing the canvas…" is painted while a tool batch runs (#249 review): sample the status
  //    line once per animation frame (what the browser paints), then run one batch.
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setModel({
    calls: 0,
    async generate() {
      return this.calls++ === 0
        ? { toolCalls: [{ name: 'create_shape', args: { shape: 'rectangle', text: 'Painted status' } }] }
        : { text: 'Added it.', toolCalls: [] };
    },
  }), window.__e2ePaintedStatus = new Set(), window.__e2eSampling = true, (function sample() {
    const text = ${el('ai-chat-status')}?.textContent;
    if (text) window.__e2ePaintedStatus.add(text);
    if (window.__e2eSampling) requestAnimationFrame(sample);
  })(), true)`);
  const beforeEdit = await evalExpr(pageSend, noticeCount);
  await send(pageSend, 'add a rectangle');
  await waitForExpr(pageSend, `!${el('ai-chat-status')} && [...document.querySelectorAll('[data-testid="ai-chat-message-assistant"]')].some((m) => m.textContent.includes('Added it.'))`, 'the editing response to finish');
  const painted = await evalExpr(pageSend, `(window.__e2eSampling = false, [...window.__e2ePaintedStatus])`);
  assert(painted.includes('Editing the canvas…'), 'The "Editing the canvas…" status is painted while the batch runs', painted);
  assert((await evalExpr(pageSend, noticeCount)) === beforeEdit, 'The editing response simply finished');
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_STORE__.getState().undo(), delete window.__e2ePaintedStatus, delete window.__e2eSampling, true)`);
  console.log('  ✓ "Editing the canvas…" is painted while the AI changes the canvas');

  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setModel(null), ${el('ai-chat-close-btn')}.click(), true)`);
  await waitForExpr(pageSend, `!${panelOpen}`, 'the panel to close');
}
