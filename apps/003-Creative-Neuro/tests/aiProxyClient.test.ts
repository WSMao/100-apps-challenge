import { describe, expect, it, vi } from 'vitest';
import { AiProxyError, requestAi } from '../src/ai/aiProxyClient';

const chat = { model: 'gemini-2.5-flash', method: 'generateContent', body: { contents: [] } } as const;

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
