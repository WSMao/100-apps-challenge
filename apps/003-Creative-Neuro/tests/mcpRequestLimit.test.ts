/**
 * #332 / #250 review — the Supabase side of the request limit: the server counts through the database function
 * `mcp_take_request` (SECURITY DEFINER, owner = auth.uid()), never by writing the table itself, so the user's own token
 * cannot reset its count. A small fake of the function stands for Supabase; the SQL is in the migration and is not run here.
 */
import { describe, expect, it } from 'vitest';
import { createSupabaseRequestLimiter } from '../server/mcpRequestLimit';
import { createFakeRpcDatabase } from './helpers/fakeSupabaseRpc';

describe('the Supabase request limiter', () => {
  it('counts each request through the database function and refuses over the limit within the window', async () => {
    const database = createFakeRpcDatabase({ now: () => 500 });
    const limiter = createSupabaseRequestLimiter(database.clientFor('user-1'), { limit: 2, windowMs: 1000 });
    expect((await limiter.take()).allowed).toBe(true);
    expect((await limiter.take()).allowed).toBe(true);
    expect(await limiter.take()).toEqual({ allowed: false, limit: 2, windowSeconds: 1 });
    expect(new Set(database.calls.map((c) => c.fn))).toEqual(new Set(['mcp_take_request']));
  });

  it('never sends a user id: the database decides whose request it is', async () => {
    const database = createFakeRpcDatabase();
    await createSupabaseRequestLimiter(database.clientFor('user-1')).take();
    expect(Object.keys(database.calls[0].args).sort()).toEqual(['p_limit', 'p_window_seconds']);
  });

  it('counts each user on their own', async () => {
    const database = createFakeRpcDatabase();
    const first = createSupabaseRequestLimiter(database.clientFor('user-1'), { limit: 1 });
    const second = createSupabaseRequestLimiter(database.clientFor('user-2'), { limit: 1 });
    expect((await first.take()).allowed).toBe(true);
    expect((await second.take()).allowed).toBe(true);
    expect((await first.take()).allowed).toBe(false);
  });

  it('forgets requests older than the window', async () => {
    let now = 0;
    const database = createFakeRpcDatabase({ now: () => now });
    const limiter = createSupabaseRequestLimiter(database.clientFor('user-1'), { limit: 1, windowMs: 1000 });
    expect((await limiter.take()).allowed).toBe(true);
    now = 5000;
    expect((await limiter.take()).allowed).toBe(true);
    expect(database.requests.map((r) => r.at)).toEqual([5000]);
  });

  it('fails (rejects) when the function cannot be used, so the caller can say so', async () => {
    const limiter = createSupabaseRequestLimiter(createFakeRpcDatabase({ failWith: 'function mcp_take_request does not exist' }).clientFor('user-1'));
    await expect(limiter.take()).rejects.toThrow('mcp_take_request');
  });
});
