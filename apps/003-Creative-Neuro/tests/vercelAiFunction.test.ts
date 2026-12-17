/**
 * #319 — the AI proxy as a Vercel serverless function: plain web `Request` -> `Response` handlers around
 * `handleAiRequest`, configured only from the server environment. The network (Gemini, Supabase) is faked.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import aiFunction from '../api/ai/index';
import statusFunction from '../api/ai/status';
import { createAiFunction } from '../server/aiFunction';

const GEMINI_KEY = 'dummy-gemini-key-0000';
const SUPABASE = { VITE_SUPABASE_URL: 'https://preview-project.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_dummy' };
const chat = JSON.stringify({ model: 'gemini-3.5-flash', method: 'generateContent', body: { contents: [] } });

/** Supabase accepts only `good-token`; Gemini answers with an empty candidate list. */
function fakeNetwork() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/auth/v1/user')) {
      const ok = new Headers(init?.headers).get('authorization') === 'Bearer good-token';
      return ok ? Response.json({ id: 'user-1' }) : new Response('{}', { status: 401 });
    }
    return Response.json({ candidates: [] });
  });
}

const post = (token?: string) =>
  new Request('https://neuro.example/api/ai', {
    method: 'POST',
    headers: token ? { authorization: `Bearer ${token}`, 'content-type': 'application/json' } : { 'content-type': 'application/json' },
    body: chat,
  });

afterEach(() => vi.unstubAllEnvs());

describe('AI proxy as a serverless function', () => {
  it('forwards a signed-in request to Gemini, with the Key only on the server side', async () => {
    const network = fakeNetwork();
    const handler = createAiFunction({ GEMINI_API_KEY: GEMINI_KEY, ...SUPABASE }, network);

    const response = await handler(post('good-token'));

    expect(response.status).toBe(200);
    const geminiCall = network.mock.calls.find(([url]) => String(url).includes('generativelanguage'));
    expect(new Headers(geminiCall?.[1]?.headers).get('x-goog-api-key')).toBe(GEMINI_KEY);
    expect(await response.text()).not.toContain(GEMINI_KEY);
  });

  it('answers 401 for a missing or invalid sign-in without calling Gemini', async () => {
    const network = fakeNetwork();
    const handler = createAiFunction({ GEMINI_API_KEY: GEMINI_KEY, ...SUPABASE }, network);

    for (const request of [post(), post('bad-token')]) {
      const response = await handler(request);
      expect(response.status).toBe(401);
      expect((await response.json()).error.code).toBe('unauthorized');
    }
    expect(network.mock.calls.some(([url]) => String(url).includes('generativelanguage'))).toBe(false);
  });

  it('never accepts the fake sign-in token, even when Supabase is not configured', async () => {
    const network = fakeNetwork();
    const handler = createAiFunction({ GEMINI_API_KEY: GEMINI_KEY }, network);

    const response = await handler(post('fake-access-token'));

    expect(response.status).toBe(401);
    expect(network).not.toHaveBeenCalled();
  });

  it('asks the Supabase project named by its own environment (Preview and Production differ only by values)', async () => {
    const network = fakeNetwork();
    const preview = createAiFunction({ GEMINI_API_KEY: GEMINI_KEY, ...SUPABASE }, network);
    const production = createAiFunction(
      { GEMINI_API_KEY: GEMINI_KEY, VITE_SUPABASE_URL: 'https://prod-project.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_prod' },
      network,
    );

    await preview(post('good-token'));
    await production(post('good-token'));

    const verified = network.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/auth/v1/user'));
    expect(verified).toEqual([
      'https://preview-project.supabase.co/auth/v1/user',
      'https://prod-project.supabase.co/auth/v1/user',
    ]);
  });
});

describe('the files Vercel serves under /api', () => {
  it('/api/ai and /api/ai/status read process.env at request time and share the proxy behaviour', async () => {
    vi.stubEnv('GEMINI_API_KEY', GEMINI_KEY);
    vi.stubEnv('VITE_SUPABASE_URL', SUPABASE.VITE_SUPABASE_URL);
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', SUPABASE.VITE_SUPABASE_PUBLISHABLE_KEY);
    vi.stubGlobal('fetch', fakeNetwork());

    const signedOut = await statusFunction.fetch(new Request('https://neuro.example/api/ai/status'));
    const status = await statusFunction.fetch(
      new Request('https://neuro.example/api/ai/status', { headers: { authorization: 'Bearer good-token' } }),
    );
    const answer = await aiFunction.fetch(post('good-token'));

    expect(signedOut.status).toBe(401);
    expect(await status.json()).toEqual({ configured: true });
    expect(answer.status).toBe(200);
    vi.unstubAllGlobals();
  });
});
