/**
 * Review fix (#275): cloud images must not be orphaned. Deleting a cloud project removes its files first
 * (a failed removal leaves the project so the user can retry), whether or not this session has seen the
 * project; and the start-up sweep removes cloud files no cloud project references, carefully.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CreativeNeuroDB, deleteProjectWithAssets, registerCloudAssets, registerCloudRepository, type AssetRecord } from '../src/db/index.ts';
import { createCloudAssetStore } from '../src/cloud/cloudAssets.ts';
import type { CloudFiles } from '../src/cloud/cloudAssets.ts';
import { createFakeCloudFiles, createMemoryCloudStorage } from '../src/cloud/fakeCloudFiles.ts';
import { createFakeCloudRows } from '../src/cloud/fakeCloudRows.ts';
import { cloudRowOfRecord } from '../src/cloud/cloudProjectRepository.ts';
import { createCloudProjectRepository } from './helpers/plainCloudRepository.ts';
import { sweepUnreferencedCloudFiles } from '../src/workspace/assetCleanup.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';

const asset = (id: string, projectId: string, createdAt = 5): AssetRecord => ({
  id, projectId, mimeType: 'image/png', blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }), createdAt,
});
const projectWithImages = (id: string, assetIds: string[]): ProjectRecord => {
  const seed = createSeedProject();
  const nodes = { ...seed.nodes } as Record<string, any>;
  for (const assetId of assetIds) nodes[`n-${assetId}`] = { id: `n-${assetId}`, type: 'image', position: { x: 0, y: 0 }, data: { assetId } };
  return { ...seed.project, id, name: id, boards: seed.boards, pages: seed.pages, nodes, edges: seed.edges, location: { kind: 'cloud' } };
};

describe('cloud images and deletion / sweeping', () => {
  let database = new CreativeNeuroDB();
  const user = 'alice';
  let filesStorage = createMemoryCloudStorage();
  let rowsStorage = createMemoryCloudStorage();
  let failRemove = false;
  const rows = () => createFakeCloudRows({ storage: rowsStorage, currentUserId: () => user });
  const files = (): CloudFiles => {
    const base = createFakeCloudFiles({ storage: filesStorage, currentUserId: () => user });
    return { ...base, remove: async (paths) => { if (failRemove) throw new Error('storage unavailable'); return base.remove(paths); } };
  };
  let store = createCloudAssetStore(files(), () => user);
  const seedCloud = async (id: string, assetIds: string[]) => {
    await rows().insert(cloudRowOfRecord(projectWithImages(id, assetIds)));
    for (const assetId of assetIds) await store.put(asset(assetId, id, 1));
  };
  const filesOf = async (id: string) => (await createCloudAssetStore(createFakeCloudFiles({ storage: filesStorage, currentUserId: () => user }), () => user).list(id)).map((a) => a.id).sort();

  beforeEach(() => {
    database = new CreativeNeuroDB();
    filesStorage = createMemoryCloudStorage();
    rowsStorage = createMemoryCloudStorage();
    failRemove = false;
    store = createCloudAssetStore(files(), () => user);
    registerCloudRepository(createCloudProjectRepository(rows()));
    registerCloudAssets(store);
  });
  afterEach(() => {
    registerCloudRepository(null);
    registerCloudAssets(null);
  });

  it('deleting a cloud project this session never saw or opened still removes its files', async () => {
    await seedCloud('never-seen', ['x1', 'x2']);
    await deleteProjectWithAssets('never-seen', database);
    expect(await rows().get('never-seen')).toBeNull();
    expect(await filesOf('never-seen')).toEqual([]);
  });

  it('a failed file removal leaves the project in place so the delete can be retried', async () => {
    await seedCloud('retry-me', ['y1']);
    failRemove = true;
    await expect(deleteProjectWithAssets('retry-me', database)).rejects.toThrow();
    expect(await rows().get('retry-me')).not.toBeNull();
    expect(await filesOf('retry-me')).toEqual(['y1']);
    failRemove = false;
    await deleteProjectWithAssets('retry-me', database);
    expect(await rows().get('retry-me')).toBeNull();
    expect(await filesOf('retry-me')).toEqual([]);
  });

  describe('sweeping cloud files', () => {
    const sweep = (extra: Partial<Parameters<typeof sweepUnreferencedCloudFiles>[1]> = {}) =>
      sweepUnreferencedCloudFiles(database, {
        store,
        cloud: createCloudProjectRepository(rows()),
        referencedInMemory: () => new Set(),
        otherTabsOpen: async () => false,
        isIdle: () => true,
        now: 10 * 3600 * 1000,
        ...extra,
      });

    it('removes a file no cloud project references and keeps the referenced ones', async () => {
      await seedCloud('p1', ['used']);
      await store.put(asset('stray', 'p1', 1));
      expect(await sweep()).toEqual(['stray']);
      expect(await filesOf('p1')).toEqual(['used']);
    });

    it('removes the files of a project folder whose project no longer exists anywhere', async () => {
      await seedCloud('p1', ['used']);
      await store.put(asset('left-behind', 'deleted-project', 1));
      await sweep();
      expect(await filesOf('deleted-project')).toEqual([]);
      expect(await filesOf('p1')).toEqual(['used']);
    });

    it('keeps recent files, files the open tab shows, and everything while another tab is open or an upload is pending', async () => {
      await seedCloud('p1', ['used']);
      await store.put(asset('fresh', 'p1', 10 * 3600 * 1000 - 1000)); // minutes old: its node may not be saved yet
      await store.put(asset('on-screen', 'p1', 1));
      await store.put(asset('stray', 'p1', 1));
      expect(await sweep({ referencedInMemory: () => new Set(['on-screen']), otherTabsOpen: async () => true })).toEqual([]);
      expect(await sweep({ referencedInMemory: () => new Set(['on-screen']), isIdle: () => false })).toEqual([]);
      expect(await sweep({ referencedInMemory: () => new Set(['on-screen']) })).toEqual(['stray']);
      expect(await filesOf('p1')).toEqual(['fresh', 'on-screen', 'used']);
    });

    it('deletes nothing when the cloud project list cannot be read (every file would look unused)', async () => {
      await seedCloud('p1', ['used']);
      await store.put(asset('stray', 'p1', 1));
      const broken = { ...createCloudProjectRepository(rows()), list: async () => { throw new Error('offline'); } };
      expect(await sweep({ cloud: broken })).toEqual([]);
      expect(await filesOf('p1')).toEqual(['stray', 'used']);
    });

    it('skips a project that cannot be read, and the folders of projects listed but not loaded', async () => {
      await seedCloud('p1', ['used']);
      await store.put(asset('stray', 'p1', 1));
      const unreadable = { ...createCloudProjectRepository(rows()), load: async () => null };
      expect(await sweep({ cloud: unreadable })).toEqual([]);
    });
  });
});
