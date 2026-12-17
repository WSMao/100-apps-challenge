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
