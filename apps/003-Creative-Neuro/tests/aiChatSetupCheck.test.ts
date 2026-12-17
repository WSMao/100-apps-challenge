/**
 * #249 review (D1) — when the AI chat panel opens it asks the AI proxy whether a Gemini Key is set
 * (no Gemini call) and, if the AI is not set up, says so up front with the `.env.local` steps.
 * Public seam: `aiChatSetupCheck({ fetch }, messages)` with a fake `fetch` (the network boundary).
 */
import { describe, it, expect, vi } from 'vitest';
import { aiChatSetupCheck } from '../src/components/aiChat/aiChatSetupCheck.ts';
import { aiChatEndNotice } from '../src/components/aiChat/aiChatEndNotice.ts';
import { AiProxyError } from '../src/ai/aiProxyClient.ts';
import { en } from '../src/i18n/en.ts';

const answering = (response: () => Response | Promise<Response>) => vi.fn(async () => response()) as unknown as typeof fetch;
const chatNotice = (code: 'no-key' | 'proxy-unreachable') => aiChatEndNotice({ kind: 'error', error: new AiProxyError(code, 'x') }, en);

describe('AI chat panel: setup check on open (#249 review D1)', () => {
  it('a configured proxy: nothing to say', async () => {
    expect(await aiChatSetupCheck({ fetch: answering(() => Response.json({ configured: true })) }, en)).toBeNull();
  });

  it('no Key configured: the no-Key message with every .env.local setup step', async () => {
    const notice = await aiChatSetupCheck({ fetch: answering(() => Response.json({ configured: false })) }, en);

    expect(notice).toEqual(chatNotice('no-key'));
    expect(notice?.setup?.steps).toHaveLength(en.aiChat.errors.setupSteps.length);
  });

  it('signed out or expired (401): the sign-in-again notice, not the setup steps (#318)', async () => {
    const unauthorized = answering(() =>
      Response.json({ error: { code: 'unauthorized', message: 'Sign in again' } }, { status: 401 }));

    const notice = await aiChatSetupCheck({ fetch: unauthorized, getAccessToken: async () => null }, en);

    expect(notice?.text).toMatch(/sign in again/i);
    expect(notice?.setup).toBeUndefined();
  });

  it('no proxy (e.g. the file:// build): the proxy-unreachable hint, without logging an error', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const notice = await aiChatSetupCheck({ fetch: answering(() => Promise.reject(new TypeError('Failed to fetch'))) }, en);

      expect(notice).toEqual(chatNotice('proxy-unreachable'));
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
    }
  });
});
