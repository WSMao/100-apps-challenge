/**
 * #323 — Cloud projects keep working offline (ADR-0010 point 3): every edit goes to the local cache
 * first, then up; offline edits pile up locally and upload on reconnect. The system boundaries
 * (network, timers, the cloud database) are fakes; the cache is the real Dexie one (in memory here).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CreativeNeuroDB } from '../src/db/index.ts';
import { createFakeCloudRows, createMemoryCloudStorage } from '../src/cloud/fakeCloudRows.ts';
import type { CloudProjectRows } from '../src/cloud/cloudRows.ts';
import { createSyncedCloudRepository } from '../src/cloud/syncedCloudRepository.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';
import { createFakeNetwork, createManualTimers } from './helpers/cloudSyncFakes.ts';

const record = (id: string, name: string): ProjectRecord => {
  const seed = createSeedProject();
  return { ...seed.project, id, name, boards: seed.boards, pages: seed.pages, nodes: seed.nodes, edges: seed.edges, location: { kind: 'cloud' } };
};

describe('#323 cloud offline editing and sync status', () => {
  let storage = createMemoryCloudStorage();
  let database = new CreativeNeuroDB();
  let network = createFakeNetwork(true);
  let timers = createManualTimers();
  let user: string | null = 'alice';
  /** Makes the cloud database refuse requests while the network flag still says online. */
  let cloudDown = false;

  const openRepo = (userId: () => string | null = () => user) => {
    const base = createFakeCloudRows({ storage, currentUserId: userId });
    const guard = <T>(run: () => Promise<T>) => async () => {
      if (cloudDown) throw new Error('network error');
      return run();
    };
    const rows: CloudProjectRows = {
      get: (id) => guard(() => base.get(id))(),
      list: () => guard(() => base.list())(),
      insert: (row) => guard(() => base.insert(row))(),
      upsert: (row) => guard(() => base.upsert(row))(),
      remove: (id) => guard(() => base.remove(id))(),
    };
    return createSyncedCloudRepository({ rows, database, network, timers, currentUserId: userId });
  };
  const cloudRow = async (id: string) => createFakeCloudRows({ storage, currentUserId: () => 'alice' }).get(id);

  beforeEach(() => {
    storage = createMemoryCloudStorage();
    database = new CreativeNeuroDB();
    network = createFakeNetwork(true);
    timers = createManualTimers();
    user = 'alice';
    cloudDown = false;
  });

  it('writes an online edit to the cache and uploads it; status is synced', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha'));
    expect((await cloudRow('c1'))?.name).toBe('Alpha');
    expect(repo.sync.status('c1')).toBe('synced');
    expect(await database.cloudCache.get('c1')).toMatchObject({ dirty: false, baseVersion: 1, ownerId: 'alice' });
  });

  it('offline: editing does not fail, the edit stays on this device and the status is offline', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha'));
    network.set(false);
    await expect(repo.save(record('c1', 'Edited offline'))).resolves.toBeUndefined();
    expect(repo.sync.status('c1')).toBe('offline');
    expect((await cloudRow('c1'))?.name).toBe('Alpha');
    expect((await database.cloudCache.get('c1'))?.dirty).toBe(true);
  });

  it('an offline edit is still there after the page is closed and reopened', async () => {
    const first = openRepo();
    await first.save(record('c1', 'Alpha'));
    network.set(false);
    await first.save(record('c1', 'Edited offline'));

    const reopened = openRepo(); // new page load: same IndexedDB, same (unreachable) cloud
    expect((await reopened.load('c1'))?.name).toBe('Edited offline');
    await reopened.sync.resume();
    expect(reopened.sync.hasUnsynced()).toBe(true);
    expect(reopened.sync.status('c1')).toBe('offline');
  });

  it('on reconnect the accumulated edits upload by themselves and the status becomes synced', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha'));
    network.set(false);
    await repo.save(record('c1', 'Second'));
    await repo.save(record('c1', 'Third'));
    network.set(true);
    await repo.sync.whenIdle();
    expect((await cloudRow('c1'))?.name).toBe('Third');
    expect(repo.sync.status('c1')).toBe('synced');
    expect(repo.sync.hasUnsynced()).toBe(false);
    expect(await database.cloudCache.get('c1')).toMatchObject({ dirty: false, baseVersion: 2 });
  });

  it('a project created offline is listed and uploads when the connection returns', async () => {
    const repo = openRepo();
    network.set(false);
    await repo.save(record('new1', 'Made offline'));
    expect((await repo.list()).map((s) => s.name)).toEqual(['Made offline']);
    network.set(true);
    await repo.sync.whenIdle();
    expect((await cloudRow('new1'))?.name).toBe('Made offline');
  });

  it('opening a project that was opened before works offline from the cache', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha'));
    const fresh = openRepo();
    network.set(false);
    expect((await fresh.load('c1'))?.name).toBe('Alpha'); // saved earlier, so cached
    await expect(fresh.load('never-opened')).rejects.toThrow();
  });

  it('opening online refreshes the cache from the cloud', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha'));
    // another device edits the cloud copy
    await createFakeCloudRows({ storage, currentUserId: () => 'alice' }).upsert({
      id: 'c1', name: 'From another device', description: '', pageCount: 1, projectUpdatedAt: 99, data: record('c1', 'From another device'),
    });
    expect((await repo.load('c1'))?.name).toBe('From another device');
    expect((await database.cloudCache.get('c1'))?.record.name).toBe('From another device');
  });

  it('online but the cloud refuses: unsynced, retried by the timer, then synced', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha'));
    cloudDown = true;
    await repo.save(record('c1', 'Edited'));
    expect(repo.sync.status('c1')).toBe('unsynced');
    expect(timers.pending()).toBe(1);
    cloudDown = false;
    timers.fireNext();
    await repo.sync.whenIdle();
    expect(repo.sync.status('c1')).toBe('synced');
    expect((await cloudRow('c1'))?.name).toBe('Edited');
  });

  it('reports syncing while an upload is in flight', async () => {
    const repo = openRepo();
    const seen: string[] = [];
    repo.sync.changes.subscribe(() => seen.push(repo.sync.status('c1')));
    await repo.save(record('c1', 'Alpha'));
    expect(seen).toContain('syncing');
    expect(seen[seen.length - 1]).toBe('synced');
  });

  it('never overwrites a newer cloud version (conflict handling is #325): the edit stays local and unsynced', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha'));
    network.set(false);
    await repo.save(record('c1', 'My offline edit'));
    await createFakeCloudRows({ storage, currentUserId: () => 'alice' }).upsert({
      id: 'c1', name: 'Other device', description: '', pageCount: 1, projectUpdatedAt: 99, data: record('c1', 'Other device'),
    });
    network.set(true);
    await repo.sync.whenIdle();
    expect((await cloudRow('c1'))?.name).toBe('Other device');
    expect(repo.sync.status('c1')).toBe('unsynced');
    expect(repo.sync.isBlockedByNewerCloud('c1')).toBe(true);
    expect((await database.cloudCache.get('c1'))?.record.name).toBe('My offline edit');
    expect(timers.pending()).toBe(0); // no point retrying until #325 decides
  });

  describe('the cloud row is gone or not visible to this account (ADR-0010: keep both, never overwrite)', () => {
    const hideRow = async () => createFakeCloudRows({ storage, currentUserId: () => 'alice' }).remove('c1');

    it('online: a project whose row is missing is unavailable even with dirty local edits; the edits are kept', async () => {
      const repo = openRepo();
      await repo.save(record('c1', 'Alpha'));
      network.set(false);
      await repo.save(record('c1', 'My offline edit'));
      await hideRow();
      network.set(true);
      await repo.sync.whenIdle();
      expect(await repo.load('c1')).toBeNull();
      expect((await database.cloudCache.get('c1'))?.record.name).toBe('My offline edit'); // TODO(#325) conflict copy
      expect(repo.sync.isOrphanedLocalEdits('c1')).toBe(true);
      expect((await repo.list()).map((p) => p.id)).not.toContain('c1');
    });

    it('online: a clean cached project whose row is gone is also not found', async () => {
      const repo = openRepo();
      await repo.save(record('c1', 'Alpha'));
      await hideRow();
      expect(await repo.load('c1')).toBeNull();
      expect((await repo.list()).map((p) => p.id)).not.toContain('c1');
    });

    it('upload never recreates the row of a project that was synced before', async () => {
      const repo = openRepo();
      await repo.save(record('c1', 'Alpha'));
      await hideRow();
      await repo.save(record('c1', 'Edited after the row vanished'));
      await repo.sync.whenIdle();
      expect(await cloudRow('c1')).toBeNull();
      expect(repo.sync.isOrphanedLocalEdits('c1')).toBe(true);
      expect(repo.sync.status('c1')).toBe('unsynced');
      expect(timers.pending()).toBe(0);
    });

    it('after a reload the held edits are still kept out of the list', async () => {
      const first = openRepo();
      await first.save(record('c1', 'Alpha'));
      await hideRow();
      await database.cloudCache.put({ ...(await database.cloudCache.get('c1'))!, dirty: true });
      const second = openRepo();
      expect((await second.list()).map((p) => p.id)).not.toContain('c1');
      expect(second.sync.isOrphanedLocalEdits('c1')).toBe(true);
    });

    it('offline: still opens from the cache (the cloud cannot be checked)', async () => {
      const repo = openRepo();
      await repo.save(record('c1', 'Alpha'));
      await hideRow();
      network.set(false);
      expect((await repo.load('c1'))?.name).toBe('Alpha');
    });

    it('a project created here and never uploaded inserts its row when it first uploads', async () => {
      const repo = openRepo();
      network.set(false);
      await repo.save(record('n1', 'Brand new'));
      network.set(true);
      await repo.sync.whenIdle();
      expect((await cloudRow('n1'))?.name).toBe('Brand new');
      expect(repo.sync.isOrphanedLocalEdits('n1')).toBe(false);
    });

    it('the first upload can never overwrite another account’s row with the same id', async () => {
      await createFakeCloudRows({ storage, currentUserId: () => 'bob' }).insert({
        id: 'n1', name: 'Bob’s', description: '', pageCount: 1, projectUpdatedAt: 1, data: record('n1', 'Bob’s'),
      });
      const repo = openRepo();
      await repo.save(record('n1', 'Alice’s clash'));
      await repo.sync.whenIdle();
      const bobs = await createFakeCloudRows({ storage, currentUserId: () => 'bob' }).get('n1');
      expect(bobs?.name).toBe('Bob’s');
      expect(bobs?.version).toBe(1);
      expect(repo.sync.status('n1')).toBe('unsynced');
    });
  });

  it('never uploads another account’s cached edits', async () => {
    const repo = openRepo();
    network.set(false);
    await repo.save(record('c1', 'Alice offline'));
    user = 'bob';
    network.set(true);
    await repo.sync.resume();
    await repo.sync.whenIdle();
    expect(await createFakeCloudRows({ storage, currentUserId: () => 'alice' }).get('c1')).toBeNull();
    expect(repo.sync.hasUnsynced()).toBe(false);
    expect(await repo.list()).toEqual([]);
  });

  it('save fails loudly only when the local cache itself cannot be written', async () => {
    const repo = openRepo();
    database.cloudCache.put = async () => { throw new Error('quota'); };
    await expect(repo.save(record('c1', 'Alpha'))).rejects.toThrow('quota');
  });

  it('deleting removes the cloud row and the cache', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha'));
    await repo.delete('c1');
    expect(await cloudRow('c1')).toBeNull();
    expect(await database.cloudCache.get('c1')).toBeUndefined();
  });
});
