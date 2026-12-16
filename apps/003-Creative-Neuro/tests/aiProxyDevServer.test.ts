import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { aiProxyPlugin } from '../server/viteAiProxyPlugin';

const DUMMY_KEY = 'dummy-dev-server-key-1111';

let server: ViteDevServer | undefined;
let root: string | undefined;

afterEach(async () => {
  await server?.close();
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
    const upstream = { candidates: [{ content: { parts: [{ text: 'Hi there' }] } }] };
    const fetchFake = vi.fn(async () => Response.json(upstream));
    const url = await startDevServer(`GEMINI_API_KEY=${DUMMY_KEY}\n`, fetchFake);

    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: chatRequest });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(upstream);
    const [, init] = fetchFake.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get('x-goog-api-key')).toBe(DUMMY_KEY);
  });

  it('answers no-key when .env.local has no GEMINI_API_KEY', async () => {
    vi.stubEnv('GEMINI_API_KEY', undefined);
    const fetchFake = vi.fn(async () => Response.json({}));
    const url = await startDevServer(null, fetchFake);

    const response = await fetch(url, { method: 'POST', body: chatRequest });

    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe('no-key');
    expect(fetchFake).not.toHaveBeenCalled();
  });

  it('ignores a VITE_-prefixed Key, which Vite would bundle into the front end', async () => {
    vi.stubEnv('GEMINI_API_KEY', undefined);
    const fetchFake = vi.fn(async () => Response.json({}));
    const url = await startDevServer(`VITE_GEMINI_API_KEY=${DUMMY_KEY}\n`, fetchFake);

    const response = await fetch(url, { method: 'POST', body: chatRequest });

    expect((await response.json()).error.code).toBe('no-key');
  });

  it('answers the status check from .env.local without calling Gemini or returning the Key', async () => {
    vi.stubEnv('GEMINI_API_KEY', undefined);
    const fetchFake = vi.fn(async () => Response.json({}));
    const url = await startDevServer(`GEMINI_API_KEY=${DUMMY_KEY}\n`, fetchFake);

    const response = await fetch(`${url}/status`);
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(JSON.parse(text)).toEqual({ configured: true });
    expect(text).not.toContain(DUMMY_KEY);
    expect(fetchFake).not.toHaveBeenCalled();
  });

  it('the status check says not configured when .env.local has no Key', async () => {
    vi.stubEnv('GEMINI_API_KEY', undefined);
    const url = await startDevServer(null, vi.fn(async () => Response.json({})));

    const response = await fetch(`${url}/status`);

    expect(await response.json()).toEqual({ configured: false });
  });
});
