import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, preview, type PreviewServer, type ViteDevServer } from 'vite';
import { aiProxyPlugin } from '../server/viteAiProxyPlugin';

const DUMMY_KEY = 'dummy-dev-server-key-1111';

let server: ViteDevServer | PreviewServer | undefined;
let root: string | undefined;
let previewServer: PreviewServer | undefined;

const signedIn = { 'content-type': 'application/json', authorization: 'Bearer fake-access-token' };

afterEach(async () => {
  await (server as ViteDevServer | undefined)?.close();
  await (previewServer as unknown as { close(): Promise<void> } | undefined)?.close();
  previewServer = undefined;
  server = undefined;
  if (root) fs.rmSync(root, { recursive: true, force: true });
  root = undefined;
  vi.unstubAllEnvs();
});

async function startDevServer(envLocal: string | null, fetchFake: typeof fetch): Promise<string> {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'neuro-ai-proxy-'));
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>t</title>');
  if (envLocal !== null) fs.writeFileSync(path.join(root, '.env.local'), envLocal);
  server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [aiProxyPlugin({ fetch: fetchFake })],
    server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') throw new Error('dev server has no port');
  return `http://127.0.0.1:${address.port}/api/ai`;
}

const chatRequest = JSON.stringify({
  model: 'gemini-3.5-flash',
  method: 'generateContent',
  body: { contents: [{ role: 'user', parts: [{ text: 'Hello' }] }] },
});

describe('AI proxy on the Vite dev server', () => {
  it('serves /api/ai with GEMINI_API_KEY from .env.local', async () => {
    vi.stubEnv('GEMINI_API_KEY', undefined);
    vi.stubEnv('VITE_SUPABASE_URL', undefined);
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', undefined);
    const upstream = { candidates: [{ content: { parts: [{ text: 'Hi there' }] } }] };
    const fetchFake = vi.fn(async () => Response.json(upstream));
    const url = await startDevServer(`GEMINI_API_KEY=${DUMMY_KEY}\n`, fetchFake);

    const response = await fetch(url, { method: 'POST', headers: signedIn, body: chatRequest });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(upstream);
    const [, init] = fetchFake.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get('x-goog-api-key')).toBe(DUMMY_KEY);
  });

  it('answers no-key when .env.local has no GEMINI_API_KEY', async () => {
    vi.stubEnv('GEMINI_API_KEY', undefined);
    vi.stubEnv('VITE_SUPABASE_URL', undefined);
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', undefined);
    const fetchFake = vi.fn(async () => Response.json({}));
    const url = await startDevServer(null, fetchFake);

    const response = await fetch(url, { method: 'POST', headers: signedIn, body: chatRequest });

    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe('no-key');
    expect(fetchFake).not.toHaveBeenCalled();
  });

  it('ignores a VITE_-prefixed Key, which Vite would bundle into the front end', async () => {
    vi.stubEnv('GEMINI_API_KEY', undefined);
    vi.stubEnv('VITE_SUPABASE_URL', undefined);
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', undefined);
    const fetchFake = vi.fn(async () => Response.json({}));
    const url = await startDevServer(`VITE_GEMINI_API_KEY=${DUMMY_KEY}\n`, fetchFake);

    const response = await fetch(url, { method: 'POST', headers: signedIn, body: chatRequest });

    expect((await response.json()).error.code).toBe('no-key');
  });

  it('answers the status check from .env.local without calling Gemini or returning the Key', async () => {
    vi.stubEnv('GEMINI_API_KEY', undefined);
    vi.stubEnv('VITE_SUPABASE_URL', undefined);
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', undefined);
    const fetchFake = vi.fn(async () => Response.json({}));
    const url = await startDevServer(`GEMINI_API_KEY=${DUMMY_KEY}\n`, fetchFake);

    const response = await fetch(`${url}/status`, { headers: signedIn });
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(JSON.parse(text)).toEqual({ configured: true });
    expect(text).not.toContain(DUMMY_KEY);
    expect(fetchFake).not.toHaveBeenCalled();
  });

  it('the status check says not configured when .env.local has no Key', async () => {
    vi.stubEnv('GEMINI_API_KEY', undefined);
    vi.stubEnv('VITE_SUPABASE_URL', undefined);
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', undefined);
    const url = await startDevServer(null, vi.fn(async () => Response.json({})));

    const response = await fetch(`${url}/status`, { headers: signedIn });

    expect(await response.json()).toEqual({ configured: false });
  });

  it('answers 401 without a sign-in token, status check included, and never calls Gemini', async () => {
    vi.stubEnv('GEMINI_API_KEY', undefined);
    vi.stubEnv('VITE_SUPABASE_URL', undefined);
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', undefined);
    const fetchFake = vi.fn(async () => Response.json({}));
    const url = await startDevServer(`GEMINI_API_KEY=${DUMMY_KEY}\n`, fetchFake);

    const chat = await fetch(url, { method: 'POST', body: chatRequest });
    const status = await fetch(`${url}/status`);
    const wrong = await fetch(url, { method: 'POST', headers: { authorization: 'Bearer something-else' }, body: chatRequest });

    for (const response of [chat, status, wrong]) {
      expect(response.status).toBe(401);
      expect((await response.json()).error.code).toBe('unauthorized');
    }
    expect(fetchFake).not.toHaveBeenCalled();
  });

  describe('with Supabase configured, the fake sign-in token is never accepted', () => {
    const supabaseEnv = 'VITE_SUPABASE_URL=https://proj.supabase.co\nVITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_dummy\n';

    function fakeNetwork() {
      // Supabase knows only real user tokens; it has never heard of the fake sign-in's token.
      return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith('https://proj.supabase.co/auth/v1/user')) {
          const known = new Headers(init?.headers).get('authorization') === 'Bearer real-user-token';
          return known ? Response.json({ id: 'u1' }) : Response.json({ msg: 'invalid JWT' }, { status: 401 });
        }
        return Response.json({ candidates: [] });
      });
    }

    it('rejects fake-access-token without asking Gemini', async () => {
      vi.stubEnv('GEMINI_API_KEY', undefined);
      const fetchFake = fakeNetwork();
      const url = await startDevServer(`GEMINI_API_KEY=${DUMMY_KEY}\n${supabaseEnv}`, fetchFake as unknown as typeof fetch);
      const calls = () => fetchFake.mock.calls.map(([u]) => String(u));

      const response = await fetch(url, { method: 'POST', headers: signedIn, body: chatRequest });

      expect(response.status).toBe(401);
      expect(calls().some((u) => u.includes('generativelanguage'))).toBe(false);
    });

    it('accepts a token that Supabase confirms and forwards to Gemini', async () => {
      vi.stubEnv('GEMINI_API_KEY', undefined);
      const fetchFake = fakeNetwork();
      const url = await startDevServer(`GEMINI_API_KEY=${DUMMY_KEY}\n${supabaseEnv}`, fetchFake as unknown as typeof fetch);

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer real-user-token' },
        body: chatRequest,
      });

      expect(response.status).toBe(200);
      const urls = fetchFake.mock.calls.map(([u]) => String(u));
      expect(urls[0]).toBe('https://proj.supabase.co/auth/v1/user');
      expect(urls[1]).toContain('generativelanguage');
    });
  });

  it('a preview/production-like server never accepts the fake token, even without Supabase', async () => {
    vi.stubEnv('GEMINI_API_KEY', undefined);
    vi.stubEnv('VITE_SUPABASE_URL', undefined);
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', undefined);
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'neuro-ai-proxy-'));
    fs.mkdirSync(path.join(root, 'dist'));
    fs.writeFileSync(path.join(root, 'dist', 'index.html'), '<!doctype html><title>t</title>');
    fs.writeFileSync(path.join(root, '.env.local'), `GEMINI_API_KEY=${DUMMY_KEY}\n`);
    const fetchFake = vi.fn(async () => Response.json({}));
    previewServer = await preview({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [aiProxyPlugin({ fetch: fetchFake })],
      preview: { host: '127.0.0.1', port: 0 },
    });
    const address = previewServer.httpServer.address();
    if (!address || typeof address === 'string') throw new Error('preview server has no port');

    const response = await fetch(`http://127.0.0.1:${address.port}/api/ai`, { method: 'POST', headers: signedIn, body: chatRequest });

    expect(response.status).toBe(401);
    expect(fetchFake).not.toHaveBeenCalled();
  });
});
