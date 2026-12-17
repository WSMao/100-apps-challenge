import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { deleteAccountPlugin } from '../server/viteDeleteAccountPlugin';
import type { SecretClient } from '../server/supabaseAccountBackend';
import vercelFunction from '../api/account/delete';

let server: ViteDevServer | undefined;
let root: string | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
  if (root) fs.rmSync(root, { recursive: true, force: true });
  root = undefined;
  vi.unstubAllEnvs();
});

function recordingClient() {
  const deletedUsers: string[] = [];
  const deletedRowsOf: string[] = [];
  const client: SecretClient = {
    from: () => ({ delete: () => ({ eq: async (_c, v) => (deletedRowsOf.push(v), { error: null }) }) }),
    storage: { from: () => ({ list: async () => ({ data: [], error: null }), remove: async () => ({ error: null }) }) },
    auth: { admin: { deleteUser: async (id) => (deletedUsers.push(id), { error: null }) } },
  };
  return { client, deletedUsers, deletedRowsOf };
}
const supabaseFetch = (async (_url: string, init: RequestInit) =>
  new Headers(init.headers).get('authorization') === 'Bearer good-token' ? Response.json({ id: 'user-1' }) : new Response('{}', { status: 401 })) as unknown as typeof fetch;

async function start(envLocal: string, recorder = recordingClient()) {
  vi.stubEnv('VITE_SUPABASE_URL', undefined);
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', undefined);
  vi.stubEnv('SUPABASE_SECRET_KEY', undefined);
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'neuro-delete-account-'));
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>t</title>');
  fs.writeFileSync(path.join(root, '.env.local'), envLocal);
  server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [deleteAccountPlugin({ fetch: supabaseFetch, createSecretClient: () => recorder.client })],
    server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  return { url: `http://127.0.0.1:${address.port}/api/account/delete`, ...recorder };
}
const SUPABASE = 'VITE_SUPABASE_URL=https://x.supabase.co\nVITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_x\nSUPABASE_SECRET_KEY=sb_secret_dummy\n';

describe('delete account on the Vite dev server', () => {
  it('deletes the signed-in user with the secret key from .env.local', async () => {
    const s = await start(SUPABASE);
    const res = await fetch(s.url, { method: 'POST', headers: { authorization: 'Bearer good-token' } });
    expect(res.status).toBe(200);
    expect(s.deletedRowsOf).toEqual(['user-1']);
    expect(s.deletedUsers).toEqual(['user-1']);
  });

  it('refuses a bad token and the fake sign-in token', async () => {
    const s = await start(SUPABASE);
    for (const token of ['bad', 'fake-access-token']) {
      const res = await fetch(s.url, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
      expect(res.status).toBe(401);
    }
    expect(s.deletedUsers).toEqual([]);
  });

  it('answers 503 when .env.local has no secret key', async () => {
    const s = await start('VITE_SUPABASE_URL=https://x.supabase.co\nVITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_x\n');
    const res = await fetch(s.url, { method: 'POST', headers: { authorization: 'Bearer good-token' } });
    expect(res.status).toBe(503);
  });
});

describe('delete account as a Vercel function', () => {
  it('reads the environment per request and refuses without Supabase variables', async () => {
    const res = await vercelFunction.fetch(new Request('https://neuro.example/api/account/delete', { method: 'POST', headers: { authorization: 'Bearer good-token' } }));
    expect(res.status).toBe(401);
  });
});
