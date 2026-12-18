import { describe, expect, it } from 'vitest';
import { createSupabaseUserResolver } from '../server/aiProxyAuth';
import { createDeleteAccountFunction, createSupabaseAccountBackend, type SecretClient } from '../server/supabaseAccountBackend';

type Result = { error: { message: string } | null };

/** A small in-memory Supabase: project rows, Storage files (with folders as the real list returns them), auth users. */
function fakeSupabase(opts: { failStorage?: boolean } = {}) {
  const state = {
    rows: [
      { id: 'p1', owner_id: 'user-a' },
      { id: 'p2', owner_id: 'user-a' },
      { id: 'p3', owner_id: 'user-b' },
    ],
    requests: [
      { id: 1, user_id: 'user-a' },
      { id: 2, user_id: 'user-b' },
    ],
    snapshots: [
      { id: 1, user_id: 'user-a' },
      { id: 2, user_id: 'user-b' },
    ],
    files: ['user-a/p1/img1', 'user-a/p1/img1.meta.json', 'user-a/p2/img2', 'user-b/p3/img3', 'user-b/p3/img3.meta.json'],
    users: new Set(['user-a', 'user-b']),
  };
  const client: SecretClient = {
    from: (table: string) => ({
      delete: () => ({
        eq: async (column, value): Promise<Result> => {
          if (table === 'mcp_undo_snapshots') state.snapshots = state.snapshots.filter((r) => (r as Record<string, unknown>)[column] !== value);
          else if (table === 'mcp_requests') state.requests = state.requests.filter((r) => (r as Record<string, unknown>)[column] !== value);
          else state.rows = state.rows.filter((r) => (r as Record<string, string>)[column] !== value);
          return { error: null };
        },
      }),
    }),
    storage: {
      from: () => ({
        list: async (prefix: string) => {
          if (opts.failStorage) return { data: null, error: { message: 'storage down' } };
          const dir = prefix.replace(/\/$/, '');
          const children = new Map<string, boolean>();
          for (const f of state.files) {
            if (!f.startsWith(`${dir}/`)) continue;
            const rest = f.slice(dir.length + 1);
            const [head, ...tail] = rest.split('/');
            children.set(head, children.get(head) || tail.length > 0);
          }
          return { data: [...children].map(([name, isFolder]) => ({ name, id: isFolder ? null : name })), error: null };
        },
        remove: async (paths: string[]): Promise<Result> => {
          state.files = state.files.filter((f) => !paths.includes(f));
          return { error: null };
        },
      }),
    },
    auth: {
      admin: {
        deleteUser: async (id: string): Promise<Result> => {
          state.users.delete(id);
          return { error: null };
        },
      },
    },
  };
  return { state, client };
}

describe('Supabase account backend', () => {
  it('deletes all rows, files and the login of the user, and none of another user', async () => {
    const { state, client } = fakeSupabase();
    const backend = createSupabaseAccountBackend(client);
    await backend.deleteUserData('user-a');
    await backend.deleteAuthUser('user-a');
    expect(state.rows).toEqual([{ id: 'p3', owner_id: 'user-b' }]);
    // The MCP request-limit log goes with the account (#332).
    expect(state.requests).toEqual([{ id: 2, user_id: 'user-b' }]);
    // So do the versions kept for undo (#336).
    expect(state.snapshots).toEqual([{ id: 2, user_id: 'user-b' }]);
    expect(state.files).toEqual(['user-b/p3/img3', 'user-b/p3/img3.meta.json']);
    expect([...state.users]).toEqual(['user-b']);
  });

  it('reports a storage failure instead of pretending the data is gone', async () => {
    const { client } = fakeSupabase({ failStorage: true });
    await expect(createSupabaseAccountBackend(client).deleteUserData('user-a')).rejects.toThrow('storage down');
  });
});

describe('delete account function wiring', () => {
  const env = { VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x', SUPABASE_SECRET_KEY: 'sb_secret_test' };
  const userReply = (id: string) => async () => new Response(JSON.stringify({ id }), { status: 200 });
  const post = (token = 'tok') => new Request('https://app.test/api/account/delete', { method: 'POST', headers: { authorization: `Bearer ${token}` } });

  it('resolves the user from Supabase with the publishable key and deletes exactly that user', async () => {
    const { state, client } = fakeSupabase();
    const created: Array<[string, string]> = [];
    const calls: string[] = [];
    const doFetch = (async (url: string, init: RequestInit) => {
      calls.push(`${url} ${new Headers(init.headers).get('apikey')}`);
      return userReply('user-b')();
    }) as unknown as typeof fetch;
    const handler = createDeleteAccountFunction(env, doFetch, (url, key) => (created.push([url, key]), client));
    const res = await handler(post());
    expect(res.status).toBe(200);
    expect(calls).toEqual(['https://x.supabase.co/auth/v1/user sb_publishable_x']);
    expect(created).toEqual([['https://x.supabase.co', 'sb_secret_test']]);
    expect(state.rows.map((r) => r.owner_id)).toEqual(['user-a', 'user-a']);
    expect([...state.users]).toEqual(['user-a']);
  });

  it('answers 401 for an invalid token and deletes nothing', async () => {
    const { state, client } = fakeSupabase();
    const handler = createDeleteAccountFunction(env, (async () => new Response('{}', { status: 401 })) as unknown as typeof fetch, () => client);
    expect((await handler(post())).status).toBe(401);
    expect(state.rows).toHaveLength(3);
    expect(state.users.size).toBe(2);
  });

  it('answers 503 without a secret key, and never creates a client', async () => {
    let made = false;
    const handler = createDeleteAccountFunction({ ...env, SUPABASE_SECRET_KEY: '' }, userReply('user-a') as unknown as typeof fetch, () => ((made = true), fakeSupabase().client));
    expect((await handler(post())).status).toBe(503);
    expect(made).toBe(false);
  });

  it('refuses everything without the Supabase url (the fake sign-in token is never accepted here)', async () => {
    const handler = createDeleteAccountFunction({ SUPABASE_SECRET_KEY: 'sb_secret_test' }, userReply('user-a') as unknown as typeof fetch, () => fakeSupabase().client);
    expect((await handler(post('fake-access-token'))).status).toBe(401);
  });

  it('createSupabaseUserResolver returns the id, null for 401, and throws when Supabase is down', async () => {
    const make = (status: number, body: unknown = {}) =>
      createSupabaseUserResolver({ url: 'https://x.supabase.co', publishableKey: 'k', fetch: (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch });
    expect(await make(200, { id: 'u1' })('t')).toBe('u1');
    expect(await make(401)('t')).toBeNull();
    await expect(make(500)('t')).rejects.toThrow();
  });
});
