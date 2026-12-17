/**
 * #330 — `/mcp` on the Vite dev server (`pnpm dev`) and as the Vercel function share one core. A real Vite server runs
 * with the MCP plugin and fake Supabase; a plain HTTP client talks to it.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'vite';
import { createMemoryRequestLimiter } from '../server/mcpRequestLimit';
import { mcpPlugin } from '../server/viteMcpPlugin';
import vercelMcp from '../api/mcp';
import vercelMetadata from '../api/oauth-protected-resource';
import { cloudRecord, fakeCloud, fakeSupabase, mcpToken, rpcResultOf } from './helpers/mcpFakes';
import { plainFetch } from './helpers/plainHttp';

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await Promise.resolve(cleanup()).catch(() => undefined);
  vi.unstubAllEnvs();
});

const ENV_LOCAL = 'VITE_SUPABASE_URL=https://test-project.supabase.co\nVITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_dummy\n';

async function start(envLocal: string, token: string) {
  vi.stubEnv('VITE_SUPABASE_URL', undefined);
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', undefined);
  const cloud = fakeCloud();
  await cloud.repositoryFor('user-1').save(cloudRecord('mine', 'Mine', 1_000, ['Page A']));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'neuro-mcp-'));
  cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>t</title>');
  fs.writeFileSync(path.join(root, '.env.local'), envLocal);
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [mcpPlugin({ fetch: fakeSupabase({ [token]: 'user-1' }).fetch, createRepository: ({ userId }) => cloud.repositoryFor(userId), createLimiter: () => createMemoryRequestLimiter() })],
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  });
  cleanups.push(() => server.close());
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  return `http://127.0.0.1:${address.port}`;
}

const rpc = (method: string, params: unknown = {}, id = 1) => JSON.stringify({ jsonrpc: '2.0', id, method, params });
const mcpHeaders = (token?: string) => ({
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
  ...(token ? { authorization: `Bearer ${token}` } : {}),
});

describe('/mcp on the Vite dev server', () => {
  it('asks for authorization without a token, and serves the project list with one', async () => {
    const token = mcpToken('user-1');
    const base = await start(ENV_LOCAL, token);

    const refused = await plainFetch(`${base}/mcp`, { method: 'POST', headers: mcpHeaders(), body: rpc('tools/list') });
    expect(refused.status).toBe(401);
    expect(refused.headers.get('www-authenticate')).toContain(`resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`);

    const ok = await plainFetch(`${base}/mcp`, {
      method: 'POST',
      headers: mcpHeaders(token),
      body: rpc('tools/call', { name: 'list_projects', arguments: {} }),
    });
    expect(ok.status).toBe(200);
    const message = await rpcResultOf(ok);
    expect(JSON.parse(message.result.content[0].text).projects.map((p: { id: string }) => p.id)).toEqual(['mine']);
  });

  it('serves the Protected Resource Metadata, pointing at Supabase Auth', async () => {
    const base = await start(ENV_LOCAL, mcpToken('user-1'));
    const response = await plainFetch(`${base}/.well-known/oauth-protected-resource/mcp`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ resource: `${base}/mcp`, authorization_servers: ['https://test-project.supabase.co/auth/v1'] });
  });

  it('says Supabase is not set up when .env.local has no Supabase project', async () => {
    const base = await start('', mcpToken('user-1'));
    const response = await plainFetch(`${base}/mcp`, { method: 'POST', headers: mcpHeaders(mcpToken('user-1')), body: rpc('tools/list') });
    expect(response.status).toBe(503);
  });
});

describe('/mcp as the Vercel function', () => {
  it('exports the same handlers shape as the other functions and refuses an unauthorized call', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://test-project.supabase.co');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_dummy');
    const unauthorized = await vercelMcp.fetch(new Request('https://neuro.example/mcp', { method: 'POST', headers: mcpHeaders(), body: rpc('tools/list') }));
    expect(unauthorized.status).toBe(401);
    const metadata = await vercelMetadata.fetch(new Request('https://neuro.example/.well-known/oauth-protected-resource'));
    expect(((await metadata.json()) as { resource: string }).resource).toBe('https://neuro.example/mcp');
  });
});
