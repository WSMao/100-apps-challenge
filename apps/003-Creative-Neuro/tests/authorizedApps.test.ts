/**
 * #333 — the external AIs this account authorized: listing them, revoking one (after asking), and that a revoked AI's
 * next MCP call is rejected. Supabase is faked; the fake grant store is shared by the consent service and the fake
 * Supabase that the MCP token check asks, so revoking in one is seen by the other. No network.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  createAuthorizedAppsController,
  createFakeGrantStore,
  createFakeOAuthConsent,
  createSupabaseOAuthConsent,
  type OAuthGrant,
  type OAuthConsentService,
} from '../src/auth/oauthConsent';
import { createMcpFunction } from '../server/mcpFunction';
import { fakeCloud, fakeSupabase, mcpToken, rpcResultOf, SUPABASE_ENV } from './helpers/mcpFakes';

const grant = (id: string, name: string, grantedAt = '2026-12-01T10:00:00Z'): OAuthGrant => ({
  client: { id, name, uri: `https://${id}.example`, logo_uri: '' },
  scopes: ['openid', 'email'],
  granted_at: grantedAt,
});

const serviceWith = (grants: OAuthGrant[], overrides: Partial<OAuthConsentService> = {}): OAuthConsentService => {
  let current = [...grants];
  return {
    getDetails: vi.fn(),
    approve: vi.fn(),
    deny: vi.fn(),
    listGrants: async () => [...current],
    revokeGrant: async ({ clientId }) => {
      current = current.filter((g) => g.client.id !== clientId);
    },
    ...overrides,
  };
};

describe('authorized apps controller', () => {
  it('lists the apps with their names and when they were authorized', async () => {
    const controller = createAuthorizedAppsController({ service: serviceWith([grant('a', 'Claude Desktop'), grant('b', 'Other AI')]) });
    expect(controller.state.get().status).toBe('loading');
    await controller.load();
    const state = controller.state.get();
    expect(state.status).toBe('ready');
    if (state.status === 'ready') expect(state.grants.map((g) => [g.client.name, g.granted_at])).toEqual([['Claude Desktop', '2026-12-01T10:00:00Z'], ['Other AI', '2026-12-01T10:00:00Z']]);
  });

  it('is ready with an empty list when nothing is authorized', async () => {
    const controller = createAuthorizedAppsController({ service: serviceWith([]) });
    await controller.load();
    expect(controller.state.get()).toMatchObject({ status: 'ready', grants: [] });
  });

  it('shows an error when the list cannot be loaded, and retries on load', async () => {
    let fail = true;
    const controller = createAuthorizedAppsController({ service: serviceWith([grant('a', 'A')], { listGrants: async () => { if (fail) throw new Error('offline'); return [grant('a', 'A')]; } }) });
    await controller.load();
    expect(controller.state.get()).toMatchObject({ status: 'error', message: 'offline' });
    fail = false;
    await controller.load();
    expect(controller.state.get().status).toBe('ready');
  });

  it('asks before revoking: nothing is revoked until confirmed, and cancel leaves the list alone', async () => {
    const service = serviceWith([grant('a', 'Claude Desktop')]);
    const revoke = vi.spyOn(service, 'revokeGrant');
    const controller = createAuthorizedAppsController({ service });
    await controller.load();
    controller.requestRevoke('a');
    expect(controller.state.get()).toMatchObject({ status: 'ready', confirming: { client: { id: 'a' } } });
    expect(revoke).not.toHaveBeenCalled();
    controller.cancelRevoke();
    expect(controller.state.get()).toMatchObject({ confirming: undefined });
    expect(revoke).not.toHaveBeenCalled();
  });

  it('after confirming, the app leaves the list', async () => {
    const service = serviceWith([grant('a', 'Claude Desktop'), grant('b', 'Other AI')]);
    const controller = createAuthorizedAppsController({ service });
    await controller.load();
    controller.requestRevoke('a');
    await controller.confirmRevoke();
    const state = controller.state.get();
    expect(state.status === 'ready' && state.grants.map((g) => g.client.id)).toEqual(['b']);
    expect(state.status === 'ready' && state.confirming).toBeUndefined();
  });

  it('keeps the app in the list and says so when revoking fails', async () => {
    const service = serviceWith([grant('a', 'Claude Desktop')], { revokeGrant: async () => { throw new Error('network down'); } });
    const controller = createAuthorizedAppsController({ service });
    await controller.load();
    controller.requestRevoke('a');
    await controller.confirmRevoke();
    expect(controller.state.get()).toMatchObject({ status: 'ready', error: 'network down', grants: [{ client: { id: 'a' } }] });
  });
});

describe('Supabase adapter for grants', () => {
  const clientWith = (oauth: Record<string, unknown>) => ({ auth: { oauth } }) as never;

  it('lists the grants Supabase returns', async () => {
    const service = createSupabaseOAuthConsent(clientWith({ listGrants: async () => ({ data: [grant('a', 'Claude Desktop')], error: null }) }));
    expect(await service.listGrants()).toEqual([grant('a', 'Claude Desktop')]);
  });

  it('revokes by client id', async () => {
    const revokeGrant = vi.fn(async () => ({ data: {}, error: null }));
    await createSupabaseOAuthConsent(clientWith({ revokeGrant })).revokeGrant({ clientId: 'a' });
    expect(revokeGrant).toHaveBeenCalledWith({ clientId: 'a' });
  });

  it('throws Supabase\'s message when it refuses', async () => {
    const service = createSupabaseOAuthConsent(clientWith({ listGrants: async () => ({ data: null, error: { message: 'not signed in' } }), revokeGrant: async () => ({ data: null, error: { message: 'no such grant' } }) }));
    await expect(service.listGrants()).rejects.toThrow('not signed in');
    await expect(service.revokeGrant({ clientId: 'a' })).rejects.toThrow('no such grant');
  });
});

describe('fake consent service', () => {
  it('only shows the signed-in user\'s own authorizations', async () => {
    const store = createFakeGrantStore();
    store.add('user-1', grant('a', 'Mine'));
    store.add('user-2', grant('b', 'Theirs'));
    const mine = createFakeOAuthConsent({ store, currentUserId: () => 'user-1' });
    expect((await mine.listGrants()).map((g) => g.client.id)).toEqual(['a']);
    await mine.revokeGrant({ clientId: 'b' });
    expect(store.has('user-2', 'b')).toBe(true);
  });

  it('approving an authorization adds the app to the list', async () => {
    const store = createFakeGrantStore();
    const service = createFakeOAuthConsent({ store, currentUserId: () => 'user-1' });
    await service.approve('fake-auth-1');
    expect((await service.listGrants()).map((g) => g.client.name)).toEqual(['Fake MCP client']);
  });
});

describe('revoking an authorization stops that AI at /mcp', () => {
  const listTools = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
  const post = (token: string) =>
    new Request('https://neuro.example/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}` },
      body: JSON.stringify(listTools),
    });

  it('the next call is rejected with an authorize-again error; other AIs and other users keep working', async () => {
    const store = createFakeGrantStore();
    store.add('user-1', grant('claude-desktop', 'Claude Desktop'));
    store.add('user-1', grant('other-ai', 'Other AI'));
    store.add('user-2', grant('claude-desktop', 'Claude Desktop'));
    const tokenA = mcpToken('user-1', { client_id: 'claude-desktop' });
    const tokenB = mcpToken('user-1', { client_id: 'other-ai' });
    const tokenC = mcpToken('user-2', { client_id: 'claude-desktop' });
    const supabase = fakeSupabase({ [tokenA]: 'user-1', [tokenB]: 'user-1', [tokenC]: 'user-2' }, store);
    const handler = createMcpFunction(SUPABASE_ENV, { fetch: supabase.fetch, createRepository: ({ userId }) => fakeCloud().repositoryFor(userId) });

    expect((await handler(post(tokenA))).status).toBe(200);

    const consent = createFakeOAuthConsent({ store, currentUserId: () => 'user-1' });
    await consent.revokeGrant({ clientId: 'claude-desktop' });

    const rejected = await handler(post(tokenA));
    expect(rejected.status).toBe(401);
    expect(((await rejected.json()) as { error_description: string }).error_description).toMatch(/authorize/i);
    expect(rejected.headers.get('www-authenticate')).toContain('resource_metadata=');
    expect((await rpcResultOf(await handler(post(tokenB)))).result.tools.length).toBeGreaterThan(0);
    expect((await handler(post(tokenC))).status).toBe(200);
  });
});
