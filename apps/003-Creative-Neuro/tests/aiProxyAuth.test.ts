/**
 * #318 — the AI proxy only serves signed-in requests. The platform-independent core
 * (`proxyAiRequest` / `handleAiRequest`) asks an injected verifier whether the bearer token is valid;
 * the Supabase verifier asks Supabase who the user is. The network (Gemini, Supabase) is faked.
 */
import { describe, expect, it, vi } from 'vitest';
import { handleAiRequest, proxyAiRequest } from '../server/aiProxy';
import { mcpToken, webSessionToken } from './helpers/mcpFakes';
import { createSupabaseTokenVerifier } from '../server/aiProxyAuth';

const KEY = 'dummy-key-for-tests-0000';
const chat = JSON.stringify({ model: 'gemini-3.5-flash', method: 'generateContent', body: { contents: [] } });
const acceptOnly = (good: string) => vi.fn(async (token: string) => token === good);
const geminiOk = () => vi.fn(async () => Response.json({ candidates: [] }));

describe('AI proxy core: signed-in requests only', () => {
  it('forwards to Gemini when the verifier accepts the bearer token', async () => {
    const fetchFake = geminiOk();
    const verify = acceptOnly('good-token');

    const result = await proxyAiRequest(
      { method: 'POST', bodyText: chat, authorization: 'Bearer good-token' },
      { apiKey: KEY, fetch: fetchFake, verifyAccessToken: verify },
    );

    expect(result.status).toBe(200);
    expect(verify).toHaveBeenCalledWith('good-token');
    expect(fetchFake).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['no Authorization header', undefined],
    ['an empty header', ''],
    ['a header that is not Bearer', 'Basic abc'],
    ['an empty bearer token', 'Bearer '],
    ['a token the verifier rejects (invalid or expired)', 'Bearer expired-token'],
  ])('answers 401 unauthorized without calling Gemini: %s', async (_name, authorization) => {
    const fetchFake = geminiOk();

    const result = await proxyAiRequest(
      { method: 'POST', bodyText: chat, authorization },
      { apiKey: KEY, fetch: fetchFake, verifyAccessToken: acceptOnly('good-token') },
    );

    expect(result.status).toBe(401);
    expect(JSON.parse(result.bodyText).error.code).toBe('unauthorized');
    expect(fetchFake).not.toHaveBeenCalled();
  });

  it('rejects the status check too when signed out, and answers it when signed in', async () => {
    const deps = { apiKey: KEY, fetch: geminiOk(), verifyAccessToken: acceptOnly('good-token') };

    const out = await proxyAiRequest({ method: 'GET', path: '/api/ai/status', bodyText: '' }, deps);
    const inn = await proxyAiRequest(
      { method: 'GET', path: '/api/ai/status', bodyText: '', authorization: 'Bearer good-token' },
      deps,
    );

    expect(out.status).toBe(401);
    expect(JSON.parse(inn.bodyText)).toEqual({ configured: true });
  });

  it('checks the token before anything else, even before a missing Key or a bad body', async () => {
    const result = await proxyAiRequest(
      { method: 'POST', bodyText: 'not json' },
      { apiKey: undefined, fetch: geminiOk(), verifyAccessToken: acceptOnly('good-token') },
    );
    expect(result.status).toBe(401);
  });

  it('denies everyone when no verifier is wired in', async () => {
    const fetchFake = geminiOk();
    const result = await proxyAiRequest(
      { method: 'POST', bodyText: chat, authorization: 'Bearer anything' },
      { apiKey: KEY, fetch: fetchFake, verifyAccessToken: undefined },
    );
    expect(result.status).toBe(401);
    expect(fetchFake).not.toHaveBeenCalled();
  });

  it('answers a bad-gateway error (not 401) when the verifier itself fails', async () => {
    const result = await proxyAiRequest(
      { method: 'POST', bodyText: chat, authorization: 'Bearer t' },
      { apiKey: KEY, fetch: geminiOk(), verifyAccessToken: vi.fn(async () => Promise.reject(new Error('down'))) },
    );
    expect(result.status).toBe(502);
  });

  it('reads the token from the Authorization header of a web Request (serverless shell)', async () => {
    const deps = { apiKey: KEY, fetch: geminiOk(), verifyAccessToken: acceptOnly('good-token') };
    const make = (headers: Record<string, string>) =>
      new Request('https://app.example/api/ai', { method: 'POST', headers, body: chat });

    expect((await handleAiRequest(make({ authorization: 'Bearer good-token' }), deps)).status).toBe(200);
    expect((await handleAiRequest(make({}), deps)).status).toBe(401);
  });
});

describe('Supabase token verifier: asks Supabase who the user is', () => {
  const config = { url: 'https://proj.supabase.co/', publishableKey: 'sb_publishable_dummy' };

  it('GETs /auth/v1/user with the publishable key and the user token (no secret key)', async () => {
    const fetchFake = vi.fn(async () => Response.json({ id: 'user-1', email: 'a@b.c' }));

    const ok = await createSupabaseTokenVerifier({ ...config, fetch: fetchFake })('user-token');

    expect(ok).toBe(true);
    const [url, init] = fetchFake.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://proj.supabase.co/auth/v1/user');
    const headers = new Headers(init.headers);
    expect(headers.get('apikey')).toBe('sb_publishable_dummy');
    expect(headers.get('authorization')).toBe('Bearer user-token');
  });

  it.each([401, 403])('rejects when Supabase answers %s', async (status) => {
    const fetchFake = vi.fn(async () => Response.json({ msg: 'invalid JWT' }, { status }));
    expect(await createSupabaseTokenVerifier({ ...config, fetch: fetchFake })('bad')).toBe(false);
  });

  it('rejects an answer that names no user', async () => {
    const fetchFake = vi.fn(async () => Response.json({}));
    expect(await createSupabaseTokenVerifier({ ...config, fetch: fetchFake })('t')).toBe(false);
  });

  it('throws (so the proxy answers 502, not 401) when Supabase is down', async () => {
    const outage = vi.fn(async () => new Response('oops', { status: 500 }));
    await expect(createSupabaseTokenVerifier({ ...config, fetch: outage })('t')).rejects.toThrow();
    const unreachable = vi.fn(async () => Promise.reject(new TypeError('fetch failed')));
    await expect(createSupabaseTokenVerifier({ ...config, fetch: unreachable })('t')).rejects.toThrow();
  });

  it('rejects a token issued to an MCP client (client_id claim) without asking Supabase: an outside AI must not spend the user\'s AI quota', async () => {
    const fetchFake = vi.fn(async () => Response.json({ id: 'user-1' }));
    const verify = createSupabaseTokenVerifier({ ...config, fetch: fetchFake });
    expect(await verify(mcpToken('user-1'))).toBe(false);
    expect(fetchFake).not.toHaveBeenCalled();
    expect(await verify(webSessionToken('user-1'))).toBe(true);
  });
});
