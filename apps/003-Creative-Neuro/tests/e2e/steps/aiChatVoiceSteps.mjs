/**
 * E2E Step 80 (#272, spec #249): AI chat voice input. Chrome records from its fake audio device
 * (`--use-fake-device-for-media-stream`, permission auto-granted), and a fake transcriber is
 * injected through `window.__CREATIVE_NEURO_AI__` (the E2E build has no `/api/ai`; real Gemini
 * transcription is not exercised here).
 * Hold the microphone button → recording; release → the recorded audio reaches the transcriber
 * and the transcribed text is sent as the user's message. Then: permission denied and a failed
 * transcription each show a notice and send nothing.
 */
import path from 'node:path';
import fs from 'node:fs';
import { dispatchKey, evalExpr, waitForExpr, sleep } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const TRANSCRIPT = 'add a voice rectangle';
const REPLY = 'Heard you.';
const userMessages = `[...document.querySelectorAll('[data-testid="ai-chat-message-user"]')].map((m) => m.textContent)`;

const fakeModel = `{
  async generate() { return { text: ${JSON.stringify(REPLY)}, toolCalls: [] }; },
}`;

/** Records what it was given; `window.__e2eTranscribeFails` makes it fail, `__e2eTranscribeHold` wait for `__e2eTranscribeRelease()`. */
const fakeTranscriber = `{
  calls: [],
  async transcribe(audio) {
    this.calls.push({ size: audio.size, type: audio.type });
    if (window.__e2eTranscribeFails) throw new Error('fake transcription failure');
    if (window.__e2eTranscribeHold) await new Promise((resolve) => (window.__e2eTranscribeRelease = resolve));
    return ${JSON.stringify(TRANSCRIPT)};
  },
}`;

async function mouse(pageSend, type, { x, y }) {
  await pageSend('Input.dispatchMouseEvent', {
    type,
    x: Math.round(x),
    y: Math.round(y),
    button: type === 'mouseMoved' ? 'none' : 'left',
    buttons: type === 'mousePressed' ? 1 : 0,
    clickCount: type === 'mouseMoved' ? 0 : 1,
  });
}

async function micCenter(pageSend) {
  return evalExpr(pageSend, `(() => { const r = ${el('ai-chat-voice-btn')}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
}

/** Holds the microphone button with the real mouse for `holdMs` (after recording starts), then releases. */
async function holdToTalk(pageSend, holdMs, { expectRecording = true } = {}) {
  const at = await micCenter(pageSend);
  await mouse(pageSend, 'mouseMoved', at);
  await mouse(pageSend, 'mousePressed', at);
  if (expectRecording) {
    await waitForExpr(pageSend, `${el('ai-chat-voice-btn')}.dataset.phase === 'recording'`, 'the microphone to start recording');
    const status = await evalExpr(pageSend, `${el('ai-chat-voice-status')}?.textContent ?? null`);
    assert(status, 'A "listening" line is shown while recording', status);
  } else {
    await waitForExpr(pageSend, `${el('ai-chat-voice-btn')}.dataset.phase === 'idle'`, 'the press to end');
  }
  await sleep(holdMs);
  await mouse(pageSend, 'mouseReleased', at);
}

export async function runStep80AiChatVoice(pageSend, screenshotsDir) {
  console.log('\n[E2E Step 80] Verifying AI chat voice input with a fake transcriber (#272)...');
  assert(await evalExpr(pageSend, `typeof window.__CREATIVE_NEURO_AI__?.setTranscriber === 'function'`), 'The page exposes setTranscriber');
  await evalExpr(pageSend, `(
    window.__e2eFakeTranscriber = ${fakeTranscriber},
    window.__CREATIVE_NEURO_AI__.setTranscriber(window.__e2eFakeTranscriber),
    window.__CREATIVE_NEURO_AI__.setModel(${fakeModel}),
    true
  )`);
  if (!(await evalExpr(pageSend, `Boolean(${el('ai-chat-panel')})`))) {
    await evalExpr(pageSend, `(${el('header-ai-chat-btn')}.click(), true)`);
  }
  await waitForExpr(pageSend, `Boolean(${el('ai-chat-voice-btn')})`, 'the microphone button in the open panel');
  const before = (await evalExpr(pageSend, userMessages)).length;

  // Hold, speak (Chrome's fake device), release → transcribed and sent.
  await holdToTalk(pageSend, 900);
  await waitForExpr(pageSend, `${userMessages}.length === ${before + 1}`, 'the transcribed text as a user message');
  await waitForExpr(pageSend, `[...document.querySelectorAll('[data-testid="ai-chat-message-assistant"]')].some((m) => m.textContent.includes(${JSON.stringify(REPLY)}))`, 'the AI reply to the voice message');
  const sent = await evalExpr(pageSend, `({ user: ${userMessages}.at(-1), calls: window.__e2eFakeTranscriber.calls, notice: ${el('ai-chat-voice-notice')}?.textContent ?? null })`);
  assert(sent.user === TRANSCRIPT, 'The transcribed text appears as the user message', sent);
  assert(sent.calls.length === 1 && sent.calls[0].size > 0 && sent.calls[0].type.startsWith('audio/'), 'Real recorded audio reached the transcriber', sent);
  assert(sent.notice === null, 'No notice after a successful voice message', sent);
  console.log(`  ✓ Hold → record (${sent.calls[0].type}, ${sent.calls[0].size} bytes) → release → transcribed text sent`);
  if (screenshotsDir) {
    await sleep(200);
    const shot = await pageSend('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotsDir, '80_ai_chat_voice.png'), Buffer.from(shot.result.data, 'base64'));
  }

  // A failed transcription: notice, nothing sent.
  await evalExpr(pageSend, `(window.__e2eTranscribeFails = true, true)`);
  await holdToTalk(pageSend, 700);
  await waitForExpr(pageSend, `${el('ai-chat-voice-notice')}?.dataset.kind === 'transcription-failed'`, 'the transcription failure notice');
  assert((await evalExpr(pageSend, userMessages)).length === before + 1, 'Nothing is sent when transcription fails');
  await evalExpr(pageSend, `(delete window.__e2eTranscribeFails, true)`);
  console.log('  ✓ A failed transcription is shown and nothing is sent');

  // The real transcriber with no AI proxy (file:// build): the same cause and full setup steps as the chat (#249 review).
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setTranscriber(null), true)`);
  await holdToTalk(pageSend, 700);
  await waitForExpr(pageSend, `${el('ai-chat-voice-notice')}?.dataset.kind === 'transcription-failed'`, 'the no-proxy transcription notice');
  const noProxy = await evalExpr(pageSend, `({
    hint: ${el('ai-chat-voice-notice')}.querySelector('[data-testid="ai-chat-setup-hint"]')?.textContent ?? null,
    steps: ${el('ai-chat-voice-notice')}.querySelectorAll('[data-testid="ai-chat-setup-hint"] li').length,
    users: ${userMessages}.length,
  })`);
  assert(noProxy.hint?.includes('.env.local') && noProxy.hint.includes('GEMINI_API_KEY=') && noProxy.steps === 3 && noProxy.users === before + 1,
    'No AI proxy: the voice notice shows all setup steps and sends nothing', noProxy);
  await evalExpr(pageSend, `(window.__CREATIVE_NEURO_AI__.setTranscriber(window.__e2eFakeTranscriber), true)`);
  console.log('  ✓ No AI proxy: the voice notice shows the full .env.local setup');

  // Permission denied: explains how to allow it, nothing recorded or sent.
  await evalExpr(pageSend, `(
    window.__e2eRealGetUserMedia = navigator.mediaDevices.getUserMedia,
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Permission denied', 'NotAllowedError'); },
    true
  )`);
  await holdToTalk(pageSend, 100, { expectRecording: false });
  await waitForExpr(pageSend, `${el('ai-chat-voice-notice')}?.dataset.kind === 'permission-denied'`, 'the permission-denied notice');
  const denied = await evalExpr(pageSend, `({ text: ${el('ai-chat-voice-notice')}.textContent, users: ${userMessages}.length, calls: window.__e2eFakeTranscriber.calls.length })`);
  assert(denied.text.length > 20 && denied.users === before + 1 && denied.calls === 2, 'Denied: a how-to-allow message, nothing transcribed or sent', denied);
  await evalExpr(pageSend, `(navigator.mediaDevices.getUserMedia = window.__e2eRealGetUserMedia, delete window.__e2eRealGetUserMedia, true)`);
  console.log('  ✓ Microphone permission denied → how to allow it, nothing sent');

  // While a transcription runs, a typed message cannot be sent, so the transcript is not lost (#249 review).
  const usersBefore = (await evalExpr(pageSend, userMessages)).length;
  await evalExpr(pageSend, `(window.__e2eTranscribeHold = true, true)`);
  await holdToTalk(pageSend, 700);
  await waitForExpr(pageSend, `${el('ai-chat-voice-btn')}.dataset.phase === 'transcribing'`, 'the transcription to be in progress');
  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await pageSend('Input.insertText', { text: 'typed meanwhile' });
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  await sleep(150);
  const whileTranscribing = await evalExpr(pageSend, `({ sendDisabled: ${el('ai-chat-send-btn')}?.disabled, users: ${userMessages}.length, input: ${el('ai-chat-input')}.value })`);
  assert(whileTranscribing.sendDisabled === true && whileTranscribing.users === usersBefore && whileTranscribing.input === 'typed meanwhile',
    'While transcribing, Send is disabled and Enter sends nothing (the typed text stays)', whileTranscribing);
  await evalExpr(pageSend, `(window.__e2eTranscribeHold = false, window.__e2eTranscribeRelease(), delete window.__e2eTranscribeRelease, true)`);
  await waitForExpr(pageSend, `${userMessages}.length === ${usersBefore + 1} && ${userMessages}.at(-1) === ${JSON.stringify(TRANSCRIPT)}`, 'the transcript to be sent once transcribed');
  await waitForExpr(pageSend, `!${el('ai-chat-stop-btn')} && ${el('ai-chat-send-btn')}?.disabled === false`, 'the voice response to finish and Send to come back');
  await evalExpr(pageSend, `(${el('ai-chat-input')}.focus(), true)`);
  await dispatchKey(pageSend, { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  await waitForExpr(pageSend, `${userMessages}.at(-1) === 'typed meanwhile'`, 'the typed text to be sendable afterwards');
  await waitForExpr(pageSend, `!${el('ai-chat-stop-btn')}`, 'its response to finish');
  console.log('  ✓ While transcribing, typed sending waits; the transcript is sent, then the typed text');

  await evalExpr(pageSend, `(${el('ai-chat-close-btn')}.click(), true)`);
  await evalExpr(pageSend, `(
    window.__CREATIVE_NEURO_AI__.setTranscriber(null),
    window.__CREATIVE_NEURO_AI__.setModel(null),
    delete window.__e2eFakeTranscriber,
    true
  )`);
}
