import { describe, expect, it, vi } from 'vitest';
import { AiProxyError, checkAiProxyStatus, requestAi } from '../src/ai/aiProxyClient';

const chat = { model: 'gemini-3.5-flash', method: 'generateContent', body: { contents: [] } } as const;

describe('front-end AI proxy client', () => {
  it('POSTs the request to /api/ai and returns the Gemini response', async () => {
    const upstream = { candidates: [{ content: { parts: [{ text: 'Hi' }] } }] };
    const fetchFake = vi.fn(async () => Response.json(upstream));

    const result = await requestAi(chat, { fetch: fetchFake });

    expect(result).toEqual(upstream);
    const [url, init] = fetchFake.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/ai');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual(chat);
  });

  it('throws an AiProxyError carrying the proxy error code', async () => {
    const fetchFake = vi.fn(async () =>
      Response.json({ error: { code: 'no-key', message: 'Set GEMINI_API_KEY in .env.local' } }, { status: 503 }),
    );

    const error = await requestAi(chat, { fetch: fetchFake }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AiProxyError);
    expect((error as AiProxyError).code).toBe('no-key');
    expect((error as AiProxyError).message).toContain('GEMINI_API_KEY');
  });

  it('throws proxy-unreachable when the network fails', async () => {
    const fetchFake = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    const error = await requestAi(chat, { fetch: fetchFake }).catch((e: unknown) => e);

    expect((error as AiProxyError).code).toBe('proxy-unreachable');
  });

  it('throws proxy-unreachable when the answer is not from the proxy', async () => {
    const fetchFake = vi.fn(async () => new Response('<html>Not Found</html>', { status: 404 }));

    const error = await requestAi(chat, { fetch: fetchFake }).catch((e: unknown) => e);

    expect((error as AiProxyError).code).toBe('proxy-unreachable');
  });

  it('lets a stop (abort) through unchanged so the caller can tell it apart from a failure', async () => {
    const controller = new AbortController();
    const fetchFake = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.signal).toBe(controller.signal);
      throw new DOMException('The operation was aborted.', 'AbortError');
    });
    controller.abort();

    const error = await requestAi(chat, { fetch: fetchFake as unknown as typeof fetch, signal: controller.signal }).catch(
      (e: unknown) => e,
    );

    expect(error).not.toBeInstanceOf(AiProxyError);
    expect((error as DOMException).name).toBe('AbortError');
  });
});

describe('front-end AI proxy status check', () => {
  it.each([true, false])('GETs /api/ai/status and returns { configured: %s }', async (configured) => {
    const fetchFake = vi.fn(async () => Response.json({ configured }));

    const status = await checkAiProxyStatus({ fetch: fetchFake });

    expect(status).toEqual({ configured });
    const [url, init] = fetchFake.mock.calls[0] as unknown as [string, RequestInit | undefined];
    expect(url).toBe('/api/ai/status');
    expect(init?.method ?? 'GET').toBe('GET');
  });

  it('throws proxy-unreachable when the network fails', async () => {
    const fetchFake = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    const error = await checkAiProxyStatus({ fetch: fetchFake }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AiProxyError);
    expect((error as AiProxyError).code).toBe('proxy-unreachable');
  });

  it('throws proxy-unreachable when the answer is not from the proxy (static server, no proxy)', async () => {
    const fetchFake = vi.fn(async () => new Response('<html>index</html>', { status: 200 }));

    const error = await checkAiProxyStatus({ fetch: fetchFake }).catch((e: unknown) => e);

    expect((error as AiProxyError).code).toBe('proxy-unreachable');
  });
});

describe('#318 the sign-in token goes with every AI request', () => {
  const unauthorized = () =>
    Response.json({ error: { code: 'unauthorized', message: 'Sign in again' } }, { status: 401 });

  it('requestAi sends the current access token as a Bearer header', async () => {
    const fetchFake = vi.fn(async () => Response.json({ ok: true }));

    await requestAi(chat, { fetch: fetchFake, getAccessToken: async () => 'user-token' });

    const [, init] = fetchFake.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer user-token');
  });

  it('checkAiProxyStatus sends it too', async () => {
    const fetchFake = vi.fn(async () => Response.json({ configured: true }));

    await checkAiProxyStatus({ fetch: fetchFake, getAccessToken: async () => 'user-token' });

    const [, init] = fetchFake.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer user-token');
  });

  it('sends no Authorization header when signed out (the proxy then answers 401)', async () => {
    const fetchFake = vi.fn(async () => Response.json({ ok: true }));

    await requestAi(chat, { fetch: fetchFake, getAccessToken: async () => null });

    const [, init] = fetchFake.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).has('authorization')).toBe(false);
  });

  it('a 401 becomes an AiProxyError with the unauthorized code, for requests and the status check', async () => {
    const fetchFake = vi.fn(async () => unauthorized());

    const a = await requestAi(chat, { fetch: fetchFake, getAccessToken: async () => 't' }).catch((e: unknown) => e);
    const b = await checkAiProxyStatus({ fetch: fetchFake, getAccessToken: async () => 't' }).catch((e: unknown) => e);

    expect((a as AiProxyError).code).toBe('unauthorized');
    expect((b as AiProxyError).code).toBe('unauthorized');
  });
});
