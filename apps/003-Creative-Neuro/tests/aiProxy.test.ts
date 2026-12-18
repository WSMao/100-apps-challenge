import { describe, expect, it, vi } from 'vitest';
import * as core from '../server/aiProxy';

// These tests are about forwarding; sign-in is covered in aiProxyAuth.test.ts. Every call here is signed in.
const signedIn = { verifyAccessToken: async () => true };
const proxyAiRequest = (input: core.AiProxyInput, deps: Omit<core.AiProxyDeps, 'verifyAccessToken'>) =>
  core.proxyAiRequest({ authorization: 'Bearer t', ...input }, { ...signedIn, ...deps });
const handleAiRequest = (request: Request, deps: Omit<core.AiProxyDeps, 'verifyAccessToken'>) => {
  const headers = new Headers(request.headers);
  headers.set('authorization', 'Bearer t');
  return core.handleAiRequest(new Request(request, { headers }), { ...signedIn, ...deps });
};

const DUMMY_KEY = 'dummy-key-for-tests-0000';

function geminiReply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=UTF-8' },
  });
}

function postBody(body: unknown) {
  return { method: 'POST', bodyText: JSON.stringify(body) };
}

describe('AI proxy forwarding', () => {
  it('adds the Key, forwards to Gemini and passes the response back as is', async () => {
    const upstream = { candidates: [{ content: { parts: [{ text: 'Hi' }], role: 'model' } }] };
    const fetchFake = vi.fn(async () => geminiReply(200, upstream));
    const geminiBody = { contents: [{ role: 'user', parts: [{ text: 'Hello' }] }] };

    const result = await proxyAiRequest(
      postBody({ model: 'gemini-3.5-flash', method: 'generateContent', body: geminiBody }),
      { apiKey: DUMMY_KEY, fetch: fetchFake },
    );

    expect(result.status).toBe(200);
    expect(JSON.parse(result.bodyText)).toEqual(upstream);
    expect(fetchFake).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFake.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('x-goog-api-key')).toBe(DUMMY_KEY);
    expect(JSON.parse(String(init.body))).toEqual(geminiBody);
  });

  it.each([undefined, '', '   '])('answers no-key without calling Gemini when the Key is %j', async (apiKey) => {
    const fetchFake = vi.fn(async () => geminiReply(200, {}));

    const result = await proxyAiRequest(
      postBody({ model: 'gemini-3.5-flash', method: 'generateContent', body: {} }),
      { apiKey, fetch: fetchFake },
    );

    expect(fetchFake).not.toHaveBeenCalled();
    expect(result.status).toBe(503);
    const body = JSON.parse(result.bodyText);
    expect(body.error.code).toBe('no-key');
    expect(body.error.message).toContain('GEMINI_API_KEY');
    expect(body.error.message).toContain('.env.local');
  });

  const invalidKeyReply = {
    error: {
      code: 400,
      message: 'API key not valid. Please pass a valid API key.',
      status: 'INVALID_ARGUMENT',
      details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID', domain: 'googleapis.com' }],
    },
  };
  const geminiError = (code: number, status: string, message: string) => ({ error: { code, status, message } });

  it.each([
    ['an invalid Key', 400, invalidKeyReply, 'invalid-key'],
    ['a Key without permission', 403, geminiError(403, 'PERMISSION_DENIED', 'Method doesn\'t allow unregistered callers.'), 'invalid-key'],
    ['a used-up quota', 429, geminiError(429, 'RESOURCE_EXHAUSTED', 'Resource has been exhausted (e.g. check quota).'), 'quota-exceeded'],
    ['a rejected request', 400, geminiError(400, 'INVALID_ARGUMENT', 'Invalid JSON payload received.'), 'bad-request'],
    ['an unknown model', 404, geminiError(404, 'NOT_FOUND', 'models/nope is not found.'), 'upstream-error'],
    ['an overloaded model', 503, geminiError(503, 'UNAVAILABLE', 'The model is overloaded.'), 'upstream-error'],
    ['a non-JSON failure', 500, '<html>oops</html>', 'upstream-error'],
  ] as const)('turns %s (HTTP %i, reply %#) into the %s error the front end understands', async (_label, status, reply, code) => {
    const fetchFake = vi.fn(async () =>
      typeof reply === 'string' ? new Response(reply, { status }) : geminiReply(status, reply),
    );

    const result = await proxyAiRequest(
      postBody({ model: 'gemini-3.5-flash', method: 'generateContent', body: {} }),
      { apiKey: DUMMY_KEY, fetch: fetchFake },
    );

    expect(result.status).toBeGreaterThanOrEqual(400);
    const body = JSON.parse(result.bodyText);
    expect(body.error.code).toBe(code);
    expect(body.error.upstreamStatus).toBe(status);
    expect(typeof body.error.message).toBe('string');
  });

  it('answers upstream-unreachable when Gemini cannot be reached', async () => {
    const fetchFake = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });

    const result = await proxyAiRequest(
      postBody({ model: 'gemini-3.5-flash', method: 'generateContent', body: {} }),
      { apiKey: DUMMY_KEY, fetch: fetchFake },
    );

    expect(result.status).toBe(502);
    expect(JSON.parse(result.bodyText).error.code).toBe('upstream-unreachable');
  });

  it.each([
    ['a GET request', { method: 'GET', bodyText: '' }, 405],
    ['a body that is not JSON', { method: 'POST', bodyText: 'not json' }, 400],
    ['a method the proxy does not forward', postBody({ model: 'gemini-3.5-flash', method: 'deleteModel', body: {} }), 400],
    ['a model ID that escapes the model path', postBody({ model: '../files', method: 'generateContent', body: {} }), 400],
    ['a missing body', postBody({ model: 'gemini-3.5-flash', method: 'generateContent' }), 400],
  ] as const)('rejects %s as bad-request without calling Gemini', async (_label, input, status) => {
    const fetchFake = vi.fn(async () => geminiReply(200, {}));

    const result = await proxyAiRequest(input, { apiKey: DUMMY_KEY, fetch: fetchFake });

    expect(fetchFake).not.toHaveBeenCalled();
    expect(result.status).toBe(status);
    expect(JSON.parse(result.bodyText).error.code).toBe('bad-request');
  });

  it('logs nothing and never puts the Key in its answer, even when Gemini echoes it', async () => {
    const logSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    );
    const replies = [
      () => geminiReply(400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: `API key ${DUMMY_KEY} not valid.` } }),
      () => geminiReply(500, { error: { code: 500, status: 'INTERNAL', message: `failed for ${DUMMY_KEY}` } }),
      () => geminiReply(200, { candidates: [] }),
      () => {
        throw new Error(`connect failed with ${DUMMY_KEY}`);
      },
    ];

    try {
      for (const reply of replies) {
        const result = await proxyAiRequest(
          postBody({ model: 'gemini-3.5-flash', method: 'generateContent', body: {} }),
          { apiKey: DUMMY_KEY, fetch: vi.fn(async () => reply()) },
        );
        expect(result.bodyText).not.toContain(DUMMY_KEY);
        expect(JSON.stringify(result.headers)).not.toContain(DUMMY_KEY);
      }
      for (const spy of logSpies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of logSpies) spy.mockRestore();
    }
  });
});

describe('AI proxy as a web Request handler (for a serverless function)', () => {
  it('answers a web Request with the forwarded Gemini response', async () => {
    const upstream = { candidates: [{ content: { parts: [{ text: 'ok' }] } }] };
    const fetchFake = vi.fn(async () => geminiReply(200, upstream));
    const request = new Request('https://app.example/api/ai', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'gemini-3.5-flash', method: 'generateContent', body: { contents: [] } }),
    });

    const response = await handleAiRequest(request, { apiKey: DUMMY_KEY, fetch: fetchFake });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual(upstream);
  });

  it('answers no-key as a JSON error Response', async () => {
    const request = new Request('https://app.example/api/ai', {
      method: 'POST',
      body: JSON.stringify({ model: 'gemini-3.5-flash', method: 'generateContent', body: {} }),
    });

    const response = await handleAiRequest(request, { apiKey: undefined, fetch: vi.fn() });

    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe('no-key');
  });
});

describe('AI proxy status check: is a Key configured? (no Gemini call, never the Key)', () => {
  it.each([
    [DUMMY_KEY, true],
    [undefined, false],
    ['   ', false],
  ] as const)('GET /api/ai/status with Key %j answers { configured: %s }', async (apiKey, configured) => {
    const fetchFake = vi.fn(async () => geminiReply(200, {}));

    const result = await proxyAiRequest({ method: 'GET', path: '/api/ai/status', bodyText: '' }, { apiKey, fetch: fetchFake });

    expect(fetchFake).not.toHaveBeenCalled();
    expect(result.status).toBe(200);
    expect(JSON.parse(result.bodyText)).toEqual({ configured });
    expect(result.bodyText).not.toContain(DUMMY_KEY);
  });

  it('only answers GET', async () => {
    const result = await proxyAiRequest({ method: 'POST', path: '/api/ai/status', bodyText: '{}' }, { apiKey: DUMMY_KEY, fetch: vi.fn() });

    expect(result.status).toBe(405);
    expect(JSON.parse(result.bodyText).error.code).toBe('bad-request');
  });

  it('is served by the web Request handler too', async () => {
    const response = await handleAiRequest(new Request('https://app.example/api/ai/status'), { apiKey: DUMMY_KEY, fetch: vi.fn() });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ configured: true });
  });
});
