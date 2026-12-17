/**
 * #320 — The Supabase adapter of the cloud rows, against a fake Supabase client (the system
 * boundary): the table and column names match supabase/migrations, no owner is ever sent by the
 * client (the database fills it in), and a database error reaches the caller.
 */
import { describe, it, expect } from 'vitest';
import { createSupabaseCloudRows, type SupabaseDataClient } from '../src/cloud/supabaseCloudRows.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type Row = Record<string, unknown>;

/** Just enough of the Supabase query builder: select / upsert / delete, eq, order, maybeSingle. */
function fakeClient(options: { failWith?: string } = {}) {
  const table: Row[] = [];
  const log: Array<{ op: string; table: string; payload?: unknown }> = [];
  const from = (name: string) => {
    const state = { op: 'select', filters: [] as Array<[string, unknown]>, payload: undefined as Row | undefined, columns: '' };
    const run = async () => {
      log.push({ op: state.op, table: name, payload: state.payload });
      if (options.failWith) return { data: null, error: { message: options.failWith } };
      const matching = table.filter((r) => state.filters.every(([c, v]) => r[c] === v));
      if (state.op === 'insert') {
        if (table.some((r) => r.id === state.payload!.id)) return { data: null, error: { message: 'duplicate key value' } };
        table.push({ ...state.payload, version: 1 });
        return { data: [{ version: 1 }], error: null };
      }
      if (state.op === 'update') {
        for (const row of matching) Object.assign(row, state.payload, { version: Number(row.version) + 1 });
        return { data: matching.map((r) => ({ version: r.version })), error: null };
      }
      if (state.op === 'upsert') {
        const at = table.findIndex((r) => r.id === state.payload!.id);
        if (at >= 0) table[at] = { ...table[at], ...state.payload };
        else table.push({ ...state.payload, version: 1 });
        return { data: [{ version: table[at >= 0 ? at : table.length - 1].version }], error: null };
      }
      if (state.op === 'delete') {
        for (const row of matching) table.splice(table.indexOf(row), 1);
        return { data: null, error: null };
      }
      return { data: matching, error: null };
    };
    const builder: Record<string, unknown> = {
      select: (columns: string) => ((state.columns = columns), builder),
      insert: (payload: Row) => ((state.op = 'insert'), (state.payload = payload), builder),
      update: (payload: Row) => ((state.op = 'update'), (state.payload = payload), builder),
      upsert: (payload: Row) => ((state.op = 'upsert'), (state.payload = payload), builder),
      delete: () => ((state.op = 'delete'), builder),
      eq: (column: string, value: unknown) => (state.filters.push([column, value]), builder),
      order: () => builder,
      maybeSingle: async () => {
        const { data, error } = await run();
        return { data: (data as Row[] | null)?.[0] ?? null, error };
      },
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => run().then(resolve, reject),
    };
    return builder;
  };
  return { client: { from } as unknown as SupabaseDataClient, table, log };
}

const record = (id: string): ProjectRecord => {
  const seed = createSeedProject();
  return { ...seed.project, id, name: 'Alpha', boards: seed.boards, pages: seed.pages, nodes: seed.nodes, edges: seed.edges, location: { kind: 'cloud' } };
};

const rowOf = (id: string) => ({ id, name: 'Alpha', description: '', pageCount: 1, projectUpdatedAt: 5, data: record(id) });

describe('#320 Supabase cloud rows', () => {
  it('writes a row without any owner column and reads it back', async () => {
    const { client, table, log } = fakeClient();
    const rows = createSupabaseCloudRows(client);
    await rows.upsert(rowOf('c1'));
    expect(log[0]).toMatchObject({ op: 'upsert', table: 'projects' });
    expect(Object.keys(table[0])).not.toContain('owner_id');
    expect(table[0]).toMatchObject({ id: 'c1', name: 'Alpha', page_count: 1, project_updated_at: 5 });

    const got = await rows.get('c1');
    expect(got).toMatchObject({ id: 'c1', pageCount: 1, projectUpdatedAt: 5, version: 1 });
    expect(got?.data.id).toBe('c1');
    expect(await rows.get('nope')).toBeNull();
  });

  it('insert creates a new row and refuses an id that already exists', async () => {
    const { client, table, log } = fakeClient();
    const rows = createSupabaseCloudRows(client);
    expect(await rows.insert(rowOf('c1'))).toBe(1);
    expect(log[0]).toMatchObject({ op: 'insert', table: 'projects' });
    await expect(rows.insert({ ...rowOf('c1'), name: 'Clash' })).rejects.toThrow(/duplicate/);
    expect(table[0]).toMatchObject({ name: 'Alpha' });
  });

  it('updateIfVersion is one conditional update on id AND version: zero rows touched means conflict (#325)', async () => {
    const { client, table, log } = fakeClient();
    const rows = createSupabaseCloudRows(client);
    await rows.insert(rowOf('c1'));
    expect(await rows.updateIfVersion({ ...rowOf('c1'), name: 'Mine' }, 1)).toBe(2);
    expect(log[log.length - 1]).toMatchObject({ op: 'update', table: 'projects' });
    expect(table[0]).toMatchObject({ name: 'Mine', version: 2 });
    expect(await rows.updateIfVersion({ ...rowOf('c1'), name: 'Stale' }, 1)).toBeNull();
    expect(table[0]).toMatchObject({ name: 'Mine', version: 2 });
    expect(await rows.updateIfVersion({ ...rowOf('nope') }, 1)).toBeNull();
  });

  it('lists summaries without project content and removes by id', async () => {
    const { client, log } = fakeClient();
    const rows = createSupabaseCloudRows(client);
    await rows.upsert(rowOf('c1'));
    const listed = await rows.list();
    expect(listed).toEqual([{ id: 'c1', name: 'Alpha', description: '', pageCount: 1, projectUpdatedAt: 5 }]);
    expect(log.some((l) => l.op === 'select')).toBe(true);
    await rows.remove('c1');
    expect(await rows.list()).toEqual([]);
  });

  it('throws the database error so the caller can report a failed save', async () => {
    const rows = createSupabaseCloudRows(fakeClient({ failWith: 'new row violates row-level security policy' }).client);
    await expect(rows.upsert(rowOf('c1'))).rejects.toThrow(/row-level security/);
    await expect(rows.list()).rejects.toThrow();
    await expect(rows.remove('c1')).rejects.toThrow();
  });

  it('matches the migration: same table and columns, row level security on, owner-only policies', () => {
    const sql = readFileSync(new URL('../supabase/migrations/20261217000000_cloud_projects.sql', import.meta.url), 'utf8');
    for (const column of ['id', 'owner_id', 'name', 'description', 'page_count', 'project_updated_at', 'data', 'version']) {
      expect(sql).toMatch(new RegExp(`\\n\\s+${column}\\s`));
    }
    expect(sql).toMatch(/enable row level security/i);
    for (const op of ['select', 'insert', 'update', 'delete']) expect(sql).toMatch(new RegExp(`for ${op} to authenticated`));
    expect(sql).not.toMatch(/to anon|using \(true\)|with check \(true\)/i);
  });

  it('uses the Supabase secret key only in the delete-account server module (the README lists that one use), never in src/', () => {
    const files: string[] = [];
    const walk = (dir: URL) => {
      for (const name of readdirSync(dir)) {
        const child = new URL(name, dir.href.endsWith('/') ? dir : `${dir.href}/`);
        if (statSync(child).isDirectory()) walk(child);
        else if (/\.(ts|tsx|mjs)$/.test(name)) files.push(fileURLToPath(child));
      }
    };
    walk(new URL('../src/', import.meta.url));
    walk(new URL('../server/', import.meta.url));
    const offenders = files.filter((file) => /sb_secret|service_role|SUPABASE_SECRET|SUPABASE_SERVICE/i.test(readFileSync(file, 'utf8')));
    // #326: the one allowed use. It is server-side only and its variable has no VITE_ prefix.
    const allowed = fileURLToPath(new URL('../server/supabaseAccountBackend.ts', import.meta.url));
    expect(offenders.filter((file) => file !== allowed)).toEqual([]);
    expect(offenders.some((file) => file.includes('/src/'))).toBe(false);
    expect(readFileSync(allowed, 'utf8')).not.toMatch(/VITE_[A-Z_]*SECRET/);
  });
});
