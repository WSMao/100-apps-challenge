/**
 * #332 — the Supabase side of the request limit: what the server asks the `mcp_requests` table, as the user (no secret key).
 * A fake of the query builder stands for Supabase; the SQL itself (RLS owner-only) is in the migration.
 */
import { describe, expect, it } from 'vitest';
import { createSupabaseRequestLimiter, type SupabaseLimitClient } from '../server/mcpRequestLimit';

function fakeTable(failWith?: string) {
  const rows: number[] = [];
  const log: string[] = [];
  const result = (extra = {}) => ({ error: failWith ? { message: failWith } : null, ...extra });
  const query = (op: string, filter?: (time: number) => boolean) => ({
    then: (resolve: (value: unknown) => unknown) => {
      if (op === 'insert') rows.push(now);
      const matching = rows.filter((time) => (filter ? filter(time) : true));
      if (op === 'delete') rows.splice(0, rows.length, ...rows.filter((time) => !matching.includes(time)));
      return Promise.resolve(result({ count: matching.length })).then(resolve);
    },
    select: () => query('select'),
    gte: (_c: string, iso: string) => query(op, (time) => time >= Date.parse(iso)),
    lt: (_c: string, iso: string) => query(op, (time) => time < Date.parse(iso)),
  });
  let now = 0;
  const client = {
    from: (table: string) => {
      log.push(table);
      return { insert: () => query('insert'), select: () => query('select'), delete: () => query('delete') };
    },
  } as unknown as SupabaseLimitClient;
  return { client, rows, log, at: (time: number) => (now = time) };
}

describe('the Supabase request limiter', () => {
  it('records each request in mcp_requests and refuses over the limit within the window', async () => {
    const table = fakeTable();
    const limiter = createSupabaseRequestLimiter(table.client, { limit: 2, windowMs: 1000, now: () => 500 });
    table.at(500);
    expect((await limiter.take()).allowed).toBe(true);
    expect((await limiter.take()).allowed).toBe(true);
    expect(await limiter.take()).toEqual({ allowed: false, limit: 2, windowSeconds: 1 });
    expect(new Set(table.log)).toEqual(new Set(['mcp_requests']));
  });

  it('forgets requests older than the window', async () => {
    const table = fakeTable();
    let now = 0;
    const limiter = createSupabaseRequestLimiter(table.client, { limit: 1, windowMs: 1000, now: () => now });
    table.at(0);
    expect((await limiter.take()).allowed).toBe(true);
    now = 5000;
    table.at(5000);
    expect((await limiter.take()).allowed).toBe(true);
    expect(table.rows).toEqual([5000]);
  });

  it('fails (rejects) when the table cannot be used, so the caller can say so', async () => {
    const limiter = createSupabaseRequestLimiter(fakeTable('relation "mcp_requests" does not exist').client);
    await expect(limiter.take()).rejects.toThrow('mcp_requests');
  });
});
