/**
 * #325 — The cloud has a newer version than this device last synced (another device, another tab or an
 * external AI changed it). Nothing is overwritten: with unsynced local edits the local version becomes a
 * new cloud project (the Conflict copy, images included) and the original takes the cloud version; with
 * none the newer cloud version is just loaded. Both sides keep all their edits (ADR-0010 points 4 and 5).
 * System boundaries are fakes (network, timers, clock, cloud database); the cache is the in-memory Dexie.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CreativeNeuroDB } from '../src/db/index.ts';
import { createFakeCloudRows, createMemoryCloudStorage } from '../src/cloud/fakeCloudRows.ts';
import type { CloudProjectRows } from '../src/cloud/cloudRows.ts';
import { createSyncedCloudRepository } from '../src/cloud/syncedCloudRepository.ts';
import type { ConflictResolution } from '../src/cloud/cloudSync.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';
import { createFakeNetwork, createManualTimers } from './helpers/cloudSyncFakes.ts';

const record = (id: string, name: string, assetId?: string): ProjectRecord => {
  const seed = createSeedProject();
  const nodes = { ...seed.nodes } as Record<string, any>;
  if (assetId) nodes['img-1'] = { id: 'img-1', type: 'image', position: { x: 0, y: 0 }, data: { assetId } };
  return { ...seed.project, id, name, boards: seed.boards, pages: seed.pages, nodes, edges: seed.edges, location: { kind: 'cloud' } } as ProjectRecord;
};

const NOW = new Date(2026, 11, 17, 14, 5).getTime();

describe('#325 newer cloud version: conflict copy or reload', () => {
  let storage = createMemoryCloudStorage();
  let database = new CreativeNeuroDB();
  let network = createFakeNetwork(true);
  let timers = createManualTimers();
  /** Called right before each conditional update: lets a test slip another device's write in "between". */
  let beforeUpdate: (() => Promise<void>) | null = null;
  let calls: string[] = [];
  let ids = 0;

  const asAlice = () => createFakeCloudRows({ storage, currentUserId: () => 'alice' });
  const openRepo = (net = network) => {
    const base = asAlice();
    const rows: CloudProjectRows = {
      get: (id) => base.get(id),
      list: () => base.list(),
      insert: (row) => (calls.push('insert'), base.insert(row)),
      upsert: (row) => (calls.push('upsert'), base.upsert(row)),
      updateIfVersion: async (row, version) => {
        calls.push('updateIfVersion');
        await beforeUpdate?.();
        return base.updateIfVersion(row, version);
      },
      remove: (id) => base.remove(id),
    };
    return createSyncedCloudRepository({
      rows, database, network: net, timers, currentUserId: () => 'alice', now: () => NOW, newId: () => `copy-${++ids}`,
    });
  };
  /** Another device saves the project in the cloud. */
  const otherDeviceSaves = async (id: string, name: string) => {
    const row = await asAlice().get(id);
    const data = record(id, name);
    await asAlice().updateIfVersion({ id, name, description: '', pageCount: 1, projectUpdatedAt: 99, data }, row!.version);
  };

  beforeEach(() => {
    storage = createMemoryCloudStorage();
    database = new CreativeNeuroDB();
    network = createFakeNetwork(true);
    timers = createManualTimers();
    beforeUpdate = null;
    calls = [];
    ids = 0;
  });

  it('checks the version in the database: a synced project is written by a conditional update, never read-then-upsert', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha'));
    await repo.save(record('c1', 'Beta'));
    expect(calls).toEqual(['insert', 'updateIfVersion']);
    expect((await asAlice().get('c1'))).toMatchObject({ name: 'Beta', version: 2 });
  });

  it('another device wrote in the very moment before the update: the update is refused and a conflict copy keeps the local edit', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha'));
    beforeUpdate = async () => { beforeUpdate = null; await otherDeviceSaves('c1', 'Other device'); };
    await repo.save(record('c1', 'My edit'));
    await repo.sync.whenIdle();
    expect((await asAlice().get('c1'))?.name).toBe('Other device');
    const copy = (await asAlice().list()).find((p) => p.id !== 'c1');
    expect(copy?.name).toContain('My edit');
  });

  it('offline edits meet a newer cloud on reconnect: both versions survive, the copy is named with the time, the user is told', async () => {
    const repo = openRepo();
    const resolutions: ConflictResolution[] = [];
    repo.sync.onConflictResolved((r) => resolutions.push(r));
    await repo.save(record('c1', 'Alpha'));
    network.set(false);
    await repo.save(record('c1', 'My offline edit'));
    await otherDeviceSaves('c1', 'Other device');
    network.set(true);
    await repo.sync.whenIdle();

    const original = await asAlice().get('c1');
    const copyRow = await asAlice().get('copy-1');
    expect(original?.name).toBe('Other device'); // the cloud's own edit is untouched
    expect(copyRow?.name).toBe('My offline edit (Conflict copy 2026-12-17 14:05)'); // the local edit is kept as a new project
    expect(copyRow?.data.id).toBe('copy-1');
    expect(copyRow?.data.location).toEqual({ kind: 'cloud' });
    expect(resolutions).toEqual([{ reason: 'newer-cloud', originalId: 'c1', copyId: 'copy-1', copyName: copyRow!.name }]);

    // The original now shows the cloud version, clean; nothing waits to be uploaded.
    expect((await repo.load('c1'))?.name).toBe('Other device');
    expect(await database.cloudCache.get('c1')).toMatchObject({ dirty: false, baseVersion: original!.version });
    expect(repo.sync.status('c1')).toBe('synced');
    expect(repo.sync.status('copy-1')).toBe('synced');
    expect(repo.sync.hasUnsynced()).toBe(false);
    expect(timers.pending()).toBe(0);
    expect((await repo.list()).map((p) => p.id).sort()).toEqual(['c1', 'copy-1']);
  });

  it('the conflict copy carries the images, under new ids, and its Image nodes point to them', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha', 'a1'));
    await database.assets.put({ id: 'a1', projectId: 'c1', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AAAA', createdAt: 1 });
    network.set(false);
    await repo.save(record('c1', 'My offline edit', 'a1'));
    await otherDeviceSaves('c1', 'Other device');
    network.set(true);
    await repo.sync.whenIdle();

    const copyAssets = (await database.assets.toArray()).filter((a) => a.projectId === 'copy-1');
    expect(copyAssets).toHaveLength(1);
    const copyNode = (await asAlice().get('copy-1'))!.data.nodes['img-1'] as any;
    expect(copyNode.data.assetId).toBe(copyAssets[0].id);
    expect(copyNode.data.assetId).not.toBe('a1');
    expect((await database.assets.toArray()).some((a) => a.id === 'a1' && a.projectId === 'c1')).toBe(true); // the original keeps its own
  });

  it('a first upload of the copy that fails offline stays unsynced and uploads later; nothing is lost', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha'));
    network.set(false);
    await repo.save(record('c1', 'My offline edit'));
    await otherDeviceSaves('c1', 'Other device');
    let down = true;
    network.set(true);
    // The copy's insert is refused once.
    const flaky = createSyncedCloudRepository({
      rows: { ...asAlice(), insert: async (row) => { if (down) { down = false; throw new Error('network error'); } return asAlice().insert(row); } },
      database, network, timers, currentUserId: () => 'alice', now: () => NOW, newId: () => 'copy-x',
    });
    await flaky.sync.resume();
    await flaky.sync.whenIdle();
    expect(flaky.sync.status('copy-x')).toBe('unsynced');
    expect(flaky.sync.hasUnsynced()).toBe(true);
    expect(timers.pending()).toBeGreaterThan(0);
    timers.fireNext();
    await flaky.sync.whenIdle();
    expect((await asAlice().get('copy-x'))?.name).toContain('My offline edit');
    expect(flaky.sync.hasUnsynced()).toBe(false);
  });

  describe('the cloud row is gone or not visible: the edits become a conflict copy under a new id', () => {
    const removeRow = () => asAlice().remove('c1');

    it('offline edits, then the row vanishes: on reconnect they upload as a new project and the old cache entry is deleted', async () => {
      const repo = openRepo();
      const resolutions: ConflictResolution[] = [];
      repo.sync.onConflictResolved((r) => resolutions.push(r));
      await repo.save(record('c1', 'Alpha'));
      network.set(false);
      await repo.save(record('c1', 'My offline edit'));
      await removeRow();
      network.set(true);
      await repo.sync.whenIdle();
      expect(await asAlice().get('c1')).toBeNull(); // never recreated
      expect((await asAlice().get('copy-1'))?.name).toBe('My offline edit (Conflict copy 2026-12-17 14:05)');
      expect(await database.cloudCache.get('c1')).toBeUndefined();
      expect(resolutions).toMatchObject([{ reason: 'orphaned', originalId: 'c1', copyId: 'copy-1' }]);
      expect(repo.sync.hasUnsynced()).toBe(false);
      expect((await repo.list()).map((p) => p.id)).toEqual(['copy-1']);
    });

    it('opening such a project online turns the edits into a copy and reports it as not found', async () => {
      const first = openRepo();
      await first.save(record('c1', 'Alpha'));
      network.set(false);
      await first.save(record('c1', 'My offline edit'));
      await removeRow();
      const second = openRepo();
      network.set(true);
      expect(await second.load('c1')).toBeNull();
      await second.sync.whenIdle();
      expect((await asAlice().get('copy-1'))?.name).toContain('My offline edit');
      expect(await database.cloudCache.get('c1')).toBeUndefined();
    });

    it('listing finds the orphan after a reload and resolves it once', async () => {
      const first = openRepo();
      await first.save(record('c1', 'Alpha'));
      network.set(false);
      await first.save(record('c1', 'My offline edit'));
      await removeRow();
      const second = openRepo(createFakeNetwork(true));
      const listed = await second.list();
      await second.sync.whenIdle();
      expect(listed.map((p) => p.id)).not.toContain('c1');
      expect((await second.list()).map((p) => p.id)).toEqual(['copy-1']);
      expect(await asAlice().get('copy-2')).toBeNull(); // one copy, not one per call
    });
  });

  describe('no unsynced local edits: the newer cloud version is simply loaded', () => {
    it('refreshFromCloud returns the newer record and keeps the cache clean; no copy is made', async () => {
      const repo = openRepo();
      await repo.save(record('c1', 'Alpha'));
      await otherDeviceSaves('c1', 'Other device');
      const shown = await repo.sync.refreshFromCloud('c1');
      expect(shown?.name).toBe('Other device');
      expect(await database.cloudCache.get('c1')).toMatchObject({ dirty: false, baseVersion: 2 });
      expect((await asAlice().list()).map((p) => p.id)).toEqual(['c1']);
    });

    it('nothing changed: refreshFromCloud returns null so the tab keeps its Undo history', async () => {
      const repo = openRepo();
      await repo.save(record('c1', 'Alpha'));
      expect(await repo.sync.refreshFromCloud('c1')).toBeNull();
    });

    it('offline or unknown project: null, no error', async () => {
      const repo = openRepo();
      await repo.save(record('c1', 'Alpha'));
      network.set(false);
      expect(await repo.sync.refreshFromCloud('c1')).toBeNull();
      network.set(true);
      expect(await repo.sync.refreshFromCloud('nope')).toBeNull();
    });

    it('unsynced local edits and a newer cloud: refreshFromCloud resolves the conflict (copy made) and returns the cloud version', async () => {
      const repo = openRepo();
      await repo.save(record('c1', 'Alpha'));
      network.set(false);
      await repo.save(record('c1', 'My offline edit'));
      await otherDeviceSaves('c1', 'Other device');
      network.set(true);
      const shown = await repo.sync.refreshFromCloud('c1');
      expect(shown?.name).toBe('Other device');
      await repo.sync.whenIdle();
      expect((await asAlice().get('copy-1'))?.name).toContain('My offline edit');
    });
  });
});
