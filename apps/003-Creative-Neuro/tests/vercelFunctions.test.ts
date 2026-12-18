// @vitest-environment node
/**
 * #340: Vercel runs each `api/` file with plain Node ESM, not through Vite. Before the fix every function died while
 * loading (`ERR_MODULE_NOT_FOUND` for an extensionless import), so this test builds the functions the way the Vercel build
 * command does (`pnpm build:functions`) and loads every entry in a separate Node process (no Vite, no vitest transform), then sends it one request
 * that needs no network.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Loads `entry` in plain Node and returns the status of `fetch(request)` on its default export. */
function statusInPlainNode(entry: string, url: string, init: RequestInit = {}): number {
  const script = `
    const { pathToFileURL } = await import('node:url');
    const mod = await import(pathToFileURL(process.argv[1]).href);
    const res = await mod.default.fetch(new Request(process.argv[2], JSON.parse(process.argv[3])));
    process.stdout.write(String(res.status));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script, entry, url, JSON.stringify(init)], {
    cwd: APP_ROOT,
    env: {
      PATH: process.env.PATH,
      VITE_SUPABASE_URL: 'https://example.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return Number(out);
}

const post = { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' };

describe('#340 Vercel functions load and answer in plain Node', () => {
  beforeAll(() => {
    execFileSync(process.execPath, ['scripts/build-functions.mjs'], { cwd: APP_ROOT, stdio: 'pipe' });
  }, 120_000);

  it('the protected resource metadata answers 200', () => {
    expect(statusInPlainNode('api/oauth-protected-resource.ts', 'https://neuro.test/.well-known/oauth-protected-resource/mcp')).toBe(200);
  });

  it('/mcp without a token answers 401', () => {
    expect(
      statusInPlainNode('api/mcp.ts', 'https://neuro.test/mcp', {
        ...post,
        headers: { ...post.headers, accept: 'application/json, text/event-stream' },
      }),
    ).toBe(401);
  });

  it('/api/ai without a token answers 401', () => {
    expect(statusInPlainNode('api/ai/index.ts', 'https://neuro.test/api/ai', post)).toBe(401);
  });

  it('/api/ai/status loads and answers', () => {
    expect(statusInPlainNode('api/ai/status.ts', 'https://neuro.test/api/ai/status')).toBeLessThan(500);
  });

  it('/api/account/delete without a token answers 401', () => {
    expect(statusInPlainNode('api/account/delete.ts', 'https://neuro.test/api/account/delete', post)).toBe(401);
  });
});
