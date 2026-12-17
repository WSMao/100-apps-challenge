/**
 * #336 — the Supabase side of undo: what the server asks the `mcp_undo_snapshots` table, as the user (no secret key), and that
 * the account deletion removes the rows. A fake of the query builder stands for Supabase; the SQL (RLS owner-only, cascade
 * with the project and the account) is in the migration and is not run here.
 */
import { describe, expect, it } from 'vitest';
import { createSupabaseUndoSnapshots, type SupabaseSnapshotClient } from '../server/mcpUndoSnapshots';
import { cloudRecord } from './helpers/mcpFakes';

interface Row { id: number; project_id: string; data: unknown; version_after: number }

function fakeTable(failWith?: string) {
  const rows: Row[] = [];
  const log: string[] = [];
  let nextId = 1;
  const query = (op: string, payload: Record<string, unknown> | undefined, filters: Array<(row: Row) => boolean>, descending = false) => ({
    then: (resolve: (value: unknown) => unknown) => {
      if (failWith) return Promise.resolve({ error: { message: failWith } }).then(resolve);
      const matching = rows.filter((row) => filters.every((f) => f(row)));
      if (op === 'insert') rows.push({ id: nextId++, ...(payload as Omit<Row, 'id'>) });
      if (op === 'update') matching.forEach((row) => Object.assign(row, payload));
      if (op === 'delete') rows.splice(0, rows.length, ...rows.filter((row) => !matching.includes(row)));
      const data = [...matching].sort((a, b) => (descending ? b.id - a.id : a.id - b.id));
      return Promise.resolve({ data, error: null }).then(resolve);
    },
    select: () => query('select', payload, filters, descending),
    eq: (column: string, value: unknown) => query(op, payload, [...filters, (row) => String((row as unknown as Record<string, unknown>)[column]) === String(value)], descending),
    in: (column: string, values: unknown[]) => query(op, payload, [...filters, (row) => values.map(String).includes(String((row as unknown as Record<string, unknown>)[column]))], descending),
    order: (_column: string, options: { ascending: boolean }) => query(op, payload, filters, !options.ascending),
  });
  const client = {
    from: (table: string) => {
      log.push(table);
      return {
        insert: (values: Record<string, unknown>) => query('insert', values, []),
        update: (values: Record<string, unknown>) => query('update', values, []),
        select: () => query('select', undefined, []),
        delete: () => query('delete', undefined, []),
      };
    },
  } as unknown as SupabaseSnapshotClient;
  return { client, rows, log };
}

const record = (name: string) => cloudRecord('p1', name, 1);

describe('the Supabase undo snapshots', () => {
  it('keeps versions in mcp_undo_snapshots and hands back the newest first', async () => {
    const table = fakeTable();
    const snapshots = createSupabaseUndoSnapshots(table.client);
    await snapshots.add('p1', record('first'), 2);
    await snapshots.add('p1', record('second'), 3);
    expect(await snapshots.latest('p1')).toMatchObject({ record: { name: 'second' }, versionAfter: 3 });
    expect(new Set(table.log)).toEqual(new Set(['mcp_undo_snapshots']));
    expect(await snapshots.latest('other')).toBeNull();
  });

  it('drops the oldest beyond the limit', async () => {
    const table = fakeTable();
    const snapshots = createSupabaseUndoSnapshots(table.client, { limit: 2 });
    for (const [i, name] of ['a', 'b', 'c'].entries()) await snapshots.add('p1', record(name), i + 2);
    expect(table.rows.map((r) => (r.data as { name: string }).name)).toEqual(['b', 'c']);
  });

  it('removes one version, re-points the version after an undo, and clears a project', async () => {
    const table = fakeTable();
    const snapshots = createSupabaseUndoSnapshots(table.client);
    await snapshots.add('p1', record('a'), 2);
    await snapshots.add('p1', record('b'), 3);
    const newest = (await snapshots.latest('p1'))!;
    await snapshots.remove(newest.id);
    const older = (await snapshots.latest('p1'))!;
    await snapshots.setVersionAfter(older.id, 9);
    expect(await snapshots.latest('p1')).toMatchObject({ record: { name: 'a' }, versionAfter: 9 });
    await snapshots.clear('p1');
    expect(table.rows).toEqual([]);
  });

  it('fails (rejects) when the table cannot be used', async () => {
    const snapshots = createSupabaseUndoSnapshots(fakeTable('relation "mcp_undo_snapshots" does not exist').client);
    await expect(snapshots.add('p1', record('a'), 2)).rejects.toThrow('mcp_undo_snapshots');
  });
});
