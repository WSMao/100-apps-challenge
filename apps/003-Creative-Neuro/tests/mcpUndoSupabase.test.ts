/**
 * #336 / #250 review — the Supabase side of undo: the server keeps and reads snapshots ONLY through the database functions
 * `mcp_snapshot_*` (SECURITY DEFINER, owner = auth.uid(), the project must be the caller's own), because the table itself is
 * closed to the user's token (an outside AI could otherwise forge a snapshot). A small fake of those functions stands for
 * Supabase; the SQL is in the migration and is not run here.
 */
import { describe, expect, it } from 'vitest';
import { createSupabaseUndoSnapshots } from '../server/mcpUndoSnapshots';
import { cloudRecord } from './helpers/mcpFakes';
import { createFakeRpcDatabase } from './helpers/fakeSupabaseRpc';

const record = (name: string) => cloudRecord('p1', name, 1);
const snapshotsOf = (database: ReturnType<typeof createFakeRpcDatabase>, userId = 'user-1', limit?: number) =>
  createSupabaseUndoSnapshots(database.clientFor(userId), { limit });

describe('the Supabase undo snapshots', () => {
  it('keeps versions through the database functions and hands back the newest first', async () => {
    const database = createFakeRpcDatabase();
    const snapshots = snapshotsOf(database);
    await snapshots.add('p1', record('first'), 2);
    await snapshots.add('p1', record('second'), 3);
    expect(await snapshots.latest('p1')).toMatchObject({ record: { name: 'second' }, versionAfter: 3 });
    expect(await snapshots.latest('other')).toBeNull();
    expect([...new Set(database.calls.map((c) => c.fn))].every((fn) => fn.startsWith('mcp_snapshot_'))).toBe(true);
  });

  it('never sends a user id: the owner is the database\'s auth.uid()', async () => {
    const database = createFakeRpcDatabase();
    const snapshots = snapshotsOf(database);
    await snapshots.add('p1', record('a'), 2);
    await snapshots.latest('p1');
    await snapshots.clear('p1');
    for (const call of database.calls) expect(Object.keys(call.args).join()).not.toMatch(/user|owner/i);
  });

  it('drops the oldest beyond the limit', async () => {
    const database = createFakeRpcDatabase();
    const snapshots = snapshotsOf(database, 'user-1', 2);
    for (const [i, name] of ['a', 'b', 'c'].entries()) await snapshots.add('p1', record(name), i + 2);
    expect(database.snapshots.map((r) => (r.data as { name: string }).name)).toEqual(['b', 'c']);
  });

  it('removes one version, re-points the version after an undo, and clears a project', async () => {
    const database = createFakeRpcDatabase();
    const snapshots = snapshotsOf(database);
    await snapshots.add('p1', record('a'), 2);
    await snapshots.add('p1', record('b'), 3);
    await snapshots.remove((await snapshots.latest('p1'))!.id);
    const older = (await snapshots.latest('p1'))!;
    await snapshots.setVersionAfter(older.id, 9);
    expect(await snapshots.latest('p1')).toMatchObject({ record: { name: 'a' }, versionAfter: 9 });
    await snapshots.clear('p1');
    expect(database.snapshots).toEqual([]);
  });

  it('keeps each user\'s versions to themselves', async () => {
    const database = createFakeRpcDatabase();
    await snapshotsOf(database, 'user-1').add('p1', record('mine'), 2);
    expect(await snapshotsOf(database, 'user-2').latest('p1')).toBeNull();
  });

  it('fails (rejects) when the functions cannot be used', async () => {
    const snapshots = snapshotsOf(createFakeRpcDatabase({ failWith: 'function mcp_snapshot_add does not exist' }));
    await expect(snapshots.add('p1', record('a'), 2)).rejects.toThrow('mcp_snapshot_add');
  });
});
