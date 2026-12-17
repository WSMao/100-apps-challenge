/**
 * #330 — who may call `/mcp`: the 401 that tells an AI app to authorize first, the Protected Resource Metadata that tells it
 * where to authorize, and which access tokens are accepted. Supabase is faked; nothing goes over the network.
 */
import { describe, expect, it } from 'vitest';
import { createMcpFunction, createOAuthMetadataFunction } from '../server/mcpFunction';
import { fakeCloud, fakeSupabase, makeToken, mcpToken, rpcResultOf, SUPABASE_ENV, webSessionToken } from './helpers/mcpFakes';

const MCP_URL = 'https://neuro.example/mcp';
const listTools = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };

const post = (token?: string, body: unknown = listTools) =>
  new Request(MCP_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

function setup(users: Record<string, string> = {}) {
  const supabase = fakeSupabase(users);
  const cloud = fakeCloud();
  const handler = createMcpFunction(SUPABASE_ENV, { fetch: supabase.fetch, createRepository: ({ userId }) => cloud.repositoryFor(userId) });
  return { handler, supabase, cloud };
}

describe('/mcp authorization', () => {
  it('answers a request without a token with 401, a message that says to authorize first, and where to authorize', async () => {
    const { handler } = setup();
    const response = await handler(post());
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain('Bearer');
    expect(response.headers.get('www-authenticate')).toContain('resource_metadata="https://neuro.example/.well-known/oauth-protected-resource/mcp"');
    const body = (await response.json()) as { error: string; error_description: string };
    expect(body.error_description).toMatch(/authorize/i);
  });

  it('refuses a token Supabase does not know, and says the authorization is invalid or expired', async () => {
    const { handler } = setup({});
    const response = await handler(post(mcpToken('user-1')));
    expect(response.status).toBe(401);
    expect((await response.json() as { error_description: string }).error_description).toMatch(/expired|invalid/i);
    expect(response.headers.get('www-authenticate')).toContain('resource_metadata=');
  });

  it('refuses a token whose own expiry has passed without asking Supabase', async () => {
    const token = mcpToken('user-1', { exp: Math.floor(Date.now() / 1000) - 60 });
    const { handler, supabase } = setup({ [token]: 'user-1' });
    const response = await handler(post(token));
    expect(response.status).toBe(401);
    expect(supabase.calls).toHaveLength(0);
  });

  it('refuses a web session token: it was not issued to an MCP client (no client_id claim)', async () => {
    const token = webSessionToken('user-1');
    const { handler } = setup({ [token]: 'user-1' });
    const response = await handler(post(token));
    expect(response.status).toBe(401);
  });

  it('refuses something that is not a token at all', async () => {
    const { handler } = setup({ 'fake-access-token': 'user-1' });
    expect((await handler(post('fake-access-token'))).status).toBe(401);
    expect((await handler(post(makeToken({ client_id: 'x' }).replace(/\..*\./, '.!!!.')))).status).toBe(401);
  });

  it('accepts a token Supabase knows that carries a client_id, and serves the tool list', async () => {
    const token = mcpToken('user-1');
    const { handler } = setup({ [token]: 'user-1' });
    const response = await handler(post(token));
    expect(response.status).toBe(200);
    const body = (await rpcResultOf(response)) as { result: { tools: Array<{ name: string; description: string }> } };
    expect(body.result.tools.length).toBeGreaterThan(0);
  });

  it('resolves the user with Supabase on every request, so a revoked grant stops working at once', async () => {
    const token = mcpToken('user-1');
    const users: Record<string, string> = { [token]: 'user-1' };
    const { handler } = setup(users);
    expect((await handler(post(token))).status).toBe(200);
    delete users[token]; // Supabase now refuses the token (grant revoked / session deleted)
    expect((await handler(post(token))).status).toBe(401);
  });

  it('says so when Supabase is not configured instead of pretending the token is wrong', async () => {
    const handler = createMcpFunction({}, { fetch: fakeSupabase({}).fetch });
    const response = await handler(post(mcpToken('user-1')));
    expect(response.status).toBe(503);
  });

  it('reports a Supabase outage as a server error, not as an expired authorization', async () => {
    const token = mcpToken('user-1');
    const handler = createMcpFunction(SUPABASE_ENV, { fetch: (async () => new Response('down', { status: 500 })) as unknown as typeof fetch });
    const response = await handler(post(token));
    expect(response.status).toBe(503);
  });
});

describe('Protected Resource Metadata', () => {
  const metadata = (path: string, env = SUPABASE_ENV) => createOAuthMetadataFunction(env)(new Request(`https://neuro.example${path}`));

  it('names this MCP server and Supabase Auth as its authorization server, at both well-known paths', async () => {
    for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
      const response = await metadata(path);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        resource: MCP_URL,
        authorization_servers: ['https://test-project.supabase.co/auth/v1'],
        bearer_methods_supported: ['header'],
      });
    }
  });

  it('is not served for a path it does not own, or without Supabase', async () => {
    expect((await metadata('/.well-known/other')).status).toBe(404);
    expect((await metadata('/.well-known/oauth-protected-resource', {})).status).toBe(503);
  });

  it('uses MCP_PUBLIC_URL when the public address differs from the one the function sees', async () => {
    const response = await createOAuthMetadataFunction({ ...SUPABASE_ENV, MCP_PUBLIC_URL: 'https://public.example' })(
      new Request('http://internal:3000/.well-known/oauth-protected-resource'),
    );
    expect(((await response.json()) as { resource: string }).resource).toBe('https://public.example/mcp');
  });
});
