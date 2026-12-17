/**
 * Review fixes (#275): races inside cloud sync. A save that lands while an upload finishes must not be
 * overwritten (data loss), and an upload that actually reached the cloud must never turn into a Conflict
 * copy of itself. Boundaries are fakes (network, timers, cloud rows); the cache is the in-memory Dexie.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CreativeNeuroDB } from '../src/db/index.ts';
import { createFakeCloudRows, createMemoryCloudStorage } from '../src/cloud/fakeCloudRows.ts';
import type { CloudProjectRows } from '../src/cloud/cloudRows.ts';
import { createSyncedCloudRepository } from '../src/cloud/syncedCloudRepository.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';
import { createFakeNetwork, createManualTimers } from './helpers/cloudSyncFakes.ts';

const record = (id: string, name: string, images: string[] = []): ProjectRecord => {
  const seed = createSeedProject();
  const nodes = { ...seed.nodes } as Record<string, any>;
  for (const assetId of images) nodes[`img-${assetId}`] = { id: `img-${assetId}`, type: 'image', position: { x: 0, y: 0 }, data: { assetId } };
  return { ...seed.project, id, name, boards: seed.boards, pages: seed.pages, nodes, edges: seed.edges, location: { kind: 'cloud' } };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('cloud sync races', () => {
  let storage = createMemoryCloudStorage();
  let database = new CreativeNeuroDB();
  let calls: string[] = [];
  let hooks: { afterWrite?: () => Promise<void>; failInsertResponse?: boolean; beforeUpdate?: () => Promise<void> } = {};
  const alice = () => createFakeCloudRows({ storage, currentUserId: () => 'alice' });
  let timers = createManualTimers();
  let network = createFakeNetwork(true);
  const openRepo = () => {
    const base = alice();
    const rows: CloudProjectRows = {
      get: (id) => base.get(id),
      list: () => base.list(),
      insert: async (row) => {
        calls.push('insert');
        const version = await base.insert(row);
        if (hooks.failInsertResponse) {
          hooks.failInsertResponse = false;
          throw new Error('response lost');
        }
        return version;
      },
      upsert: (row) => base.upsert(row),
      updateIfVersion: async (row, version) => {
        calls.push('updateIfVersion');
        await hooks.beforeUpdate?.();
        const result = await base.updateIfVersion(row, version);
        await hooks.afterWrite?.();
        return result;
      },
      remove: (id) => base.remove(id),
    };
    return createSyncedCloudRepository({
      rows, database, network, timers, currentUserId: () => 'alice', newId: () => 'copy-1',
    });
  };

  beforeEach(() => {
    storage = createMemoryCloudStorage();
    database = new CreativeNeuroDB();
    calls = [];
    hooks = {};
    timers = createManualTimers();
    network = createFakeNetwork(true);
  });

  it('a save that lands just as an upload finishes is not overwritten by the upload result', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'A'));
    // The upload of B has reached the cloud; right when it re-reads the cache, the user saves C.
    const cache = database.cloudCache;
    const originalGet = cache.get.bind(cache);
    let uploaded = false;
    let savingC: Promise<void> = Promise.resolve();
    hooks.afterWrite = async () => {
      hooks.afterWrite = undefined; // only the upload of B
      uploaded = true;
    };
    (cache as unknown as { get: typeof cache.get }).get = (async (id: string) => {
      const found = await originalGet(id);
      if (uploaded) {
        uploaded = false;
        savingC = repo.save(record('c1', 'C'));
        await tick();
        await tick();
      }
      return found;
    }) as typeof cache.get;
    await repo.save(record('c1', 'B'));
    await savingC;
    await repo.sync.whenIdle();
    expect((await alice().get('c1'))?.name).toBe('C');
    expect((await originalGet('c1'))?.record.name).toBe('C');
    expect(repo.sync.hasUnsynced()).toBe(false);
    expect((await alice().list()).map((p) => p.id)).toEqual(['c1']); // C was written on top of B's version: no conflict copy of our own upload
  });

  it('an insert whose answer was lost does not clash with its own row on retry: no conflict copy, synced', async () => {
    const repo = openRepo();
    hooks.failInsertResponse = true;
    await repo.save(record('c1', 'Alpha')); // the row is in the cloud, the answer never arrived
    await repo.sync.whenIdle();
    expect((await alice().list()).map((p) => p.id)).toEqual(['c1']); // no Conflict copy
    expect(repo.sync.status('c1')).toBe('synced');
    expect(repo.sync.hasUnsynced()).toBe(false);
    expect((await database.cloudCache.get('c1'))?.baseVersion).toBe(1);
  });

  it('an update whose answer was lost does not look like another device wrote: converges without a conflict copy', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha'));
    const original = hooks;
    hooks = { ...original, afterWrite: async () => { hooks.afterWrite = undefined; throw new Error('response lost'); } };
    await repo.save(record('c1', 'Beta')); // written to the cloud (version 2), answer lost
    expect(repo.sync.status('c1')).toBe('unsynced');
    timers.fireNext();
    await repo.sync.whenIdle();
    expect((await alice().list()).map((p) => p.id)).toEqual(['c1']);
    expect((await alice().get('c1'))?.name).toBe('Beta');
    expect(repo.sync.status('c1')).toBe('synced');
    expect((await database.cloudCache.get('c1'))?.baseVersion).toBe(2);
  });

  it('a different row with the same id (another device) is still a conflict, never converged', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha'));
    const row = (await alice().get('c1'))!;
    await alice().updateIfVersion({ ...row, name: 'Other device', data: { ...row.data, name: 'Other device' } }, row.version);
    await repo.save(record('c1', 'Mine'));
    await repo.sync.whenIdle();
    expect((await alice().list()).map((p) => p.id).sort()).toEqual(['c1', 'copy-1']);
    expect((await alice().get('c1'))?.name).toBe('Other device');
  });

  it('an image added while the conflict copy is being made is copied too, and the copy points to its own copy of it', async () => {
    const repo = openRepo();
    await repo.save(record('c1', 'Alpha', ['a1']));
    await database.assets.put({ id: 'a1', projectId: 'c1', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AAAA', createdAt: 1 });
    network.set(false);
    await repo.save(record('c1', 'Offline edit', ['a1']));
    const row = (await alice().get('c1'))!;
    await alice().updateIfVersion({ ...row, name: 'Other device', data: { ...row.data, name: 'Other device' } }, row.version);

    // While the first image is being copied, the user adds a second image (saved to the cache).
    const assets = database.assets;
    const originalGet = assets.get.bind(assets);
    let injected = false;
    (assets as unknown as { get: typeof assets.get }).get = (async (key: string) => {
      if (!injected && key === 'a1') {
        injected = true;
        await assets.put({ id: 'a2', projectId: 'c1', mimeType: 'image/png', dataUrl: 'data:image/png;base64,BBBB', createdAt: 2 });
        const entry = (await database.cloudCache.get('c1'))!;
        await database.cloudCache.put({ ...entry, record: record('c1', 'Offline edit', ['a1', 'a2']), seq: entry.seq + 1 });
      }
      return originalGet(key);
    }) as typeof assets.get;
    network.set(true);
    await repo.sync.whenIdle();

    const copyRow = (await alice().get('copy-1'))!;
    const nodes = copyRow.data.nodes as Record<string, any>;
    const copied = (await database.assets.toArray()).filter((a) => a.projectId === 'copy-1').map((a) => a.id);
    expect(copied).toHaveLength(2);
    expect(copied).toContain(nodes['img-a1'].data.assetId);
    expect(copied).toContain(nodes['img-a2'].data.assetId); // remapped, not still pointing into the original project
    expect(nodes['img-a2'].data.assetId).not.toBe('a2');
  });
});
