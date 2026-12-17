/**
 * #268 — AI chat (spec #249): what the panel tells the user when a response did not simply finish.
 * Errors get a specific, readable message chosen by the AI proxy's error `code` (never the HTTP
 * status); no Key / proxy unreachable also explain the `.env.local` setup. Both languages.
 * Public seam: `aiChatEndNotice(end, messages)`.
 */
import { describe, it, expect } from 'vitest';
import { AiProxyError } from '../src/ai/aiProxyClient.ts';
import type { AiProxyErrorCode } from '../src/ai/aiProxyContract.ts';
import { ChatModelResponseError } from '../src/ai/chat/index.ts';
import { aiChatEndNotice } from '../src/components/aiChat/aiChatEndNotice.ts';
import { aiChatVoiceNotice } from '../src/components/aiChat/aiChatVoiceNotice.ts';
import { en } from '../src/i18n/en.ts';
import { zhTW } from '../src/i18n/zh-TW.ts';

const failed = (error: unknown) => ({ kind: 'error' as const, error });
const proxyError = (code: AiProxyErrorCode) => failed(new AiProxyError(code, 'developer hint', 502));

describe('#268 how a response ended, in words', () => {
  it('says nothing when the response simply finished', () => {
    expect(aiChatEndNotice({ kind: 'done' }, en)).toBeNull();
  });

  it('a stopped response is an info notice, not an error', () => {
    expect(aiChatEndNotice({ kind: 'stopped' }, en)).toMatchObject({ tone: 'info', text: 'Stopped.' });
  });

  it('quota and invalid-Key errors each get their own readable message', () => {
    const quota = aiChatEndNotice(proxyError('quota-exceeded'), en);
    const invalidKey = aiChatEndNotice(proxyError('invalid-key'), en);

    expect(quota?.tone).toBe('error');
    expect(quota?.text).toMatch(/quota|limit/i);
    expect(invalidKey?.tone).toBe('error');
    expect(invalidKey?.text).toMatch(/Key/);
    expect(invalidKey?.text).not.toBe(quota?.text);
    expect(quota?.setup).toBeUndefined();
  });

  it('every error kind has a distinct message, never the developer hint', () => {
    const errors = [
      ...(['invalid-key', 'quota-exceeded', 'bad-request', 'upstream-error', 'upstream-unreachable', 'no-key', 'proxy-unreachable', 'unauthorized'] as const).map(
        proxyError,
      ),
      failed(new ChatModelResponseError('Gemini blocked the request (SAFETY).')),
      failed(new TypeError('something unexpected')),
    ];

    const texts = errors.map((end) => aiChatEndNotice(end, en)?.text);

    expect(new Set(texts).size).toBe(errors.length);
    for (const text of texts) expect(text).not.toMatch(/developer hint|SAFETY|something unexpected/);
  });

  it('no Key: explains the cause and the .env.local setup', () => {
    const notice = aiChatEndNotice(proxyError('no-key'), en);

    expect(notice?.tone).toBe('error');
    expect(notice?.text).toMatch(/no Gemini API Key/i);
    const steps = notice?.setup?.steps.join('\n') ?? '';
    expect(steps).toContain('.env.local');
    expect(steps).toContain('GEMINI_API_KEY=');
    expect(steps).toMatch(/restart/i);
  });

  it('proxy unreachable: explains the cause and the same setup', () => {
    const notice = aiChatEndNotice(proxyError('proxy-unreachable'), en);

    expect(notice?.text).toMatch(/AI proxy/);
    expect(notice?.text).not.toBe(aiChatEndNotice(proxyError('no-key'), en)?.text);
    expect(notice?.setup?.steps.join('\n')).toContain('.env.local');
  });

  it('401 unauthorized: asks the user to sign in again, not a generic error', () => {
    const notice = aiChatEndNotice(proxyError('unauthorized'), en);

    expect(notice?.text).toMatch(/sign in again/i);
    expect(notice?.setup).toBeUndefined();
    expect(aiChatEndNotice(proxyError('unauthorized'), zhTW)?.text).toContain('重新登入');
  });

  it('speaks Traditional Chinese too', () => {
    const notice = aiChatEndNotice(proxyError('no-key'), zhTW);

    expect(notice?.text).not.toBe(aiChatEndNotice(proxyError('no-key'), en)?.text);
    expect(notice?.setup?.steps.join('\n')).toContain('.env.local');
    expect(aiChatEndNotice(proxyError('quota-exceeded'), zhTW)?.text).not.toBe(aiChatEndNotice(proxyError('quota-exceeded'), en)?.text);
  });
});

describe('voice input failures use the same notices as the chat (#249 review)', () => {
  const transcriptionFailed = (code?: AiProxyErrorCode) => ({ kind: 'transcription-failed' as const, ...(code ? { code } : {}) });

  it.each(['no-key', 'proxy-unreachable'] as const)('%s: says nothing was sent, why, and the full .env.local setup', (code) => {
    const chat = aiChatEndNotice(proxyError(code), en);
    const voice = aiChatVoiceNotice(transcriptionFailed(code), en);

    expect(voice.text).toContain(en.aiChat.voice.transcriptionFailed);
    expect(voice.text).toContain(chat?.text);
    expect(voice.setup).toEqual(chat?.setup);
    expect(voice.setup?.steps).toHaveLength(en.aiChat.errors.setupSteps.length);
  });

  it('other proxy errors reuse the chat message, without setup steps', () => {
    const voice = aiChatVoiceNotice(transcriptionFailed('quota-exceeded'), en);

    expect(voice.text).toContain(aiChatEndNotice(proxyError('quota-exceeded'), en)?.text);
    expect(voice.setup).toBeUndefined();
  });

  it('a failure without a proxy code asks to try again; microphone notices are their own text', () => {
    expect(aiChatVoiceNotice(transcriptionFailed(), en).text).toContain(en.aiChat.voice.tryAgain);
    expect(aiChatVoiceNotice({ kind: 'too-short' }, en)).toEqual({ tone: 'info', text: en.aiChat.voice.tooShort });
  });
});
