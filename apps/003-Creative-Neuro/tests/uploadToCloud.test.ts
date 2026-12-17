/**
 * #324 — Upload a local Draft / File project to the cloud as a NEW cloud project (ADR-0010 point 2).
 * System boundaries are fakes (cloud rows, cloud files, network, timers); the cache and the
 * Project Repository routing are the real ones.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  db,
  type CreativeNeuroDB,
  saveAsset,
  getAsset,
  registerCloudRepository,
  registerCloudAssets,
  repositoryFor,
  type AssetRecord,
} from '../src/db/index.ts';
import { createCloudAssetStore } from '../src/cloud/cloudAssets.ts';
import { createFakeCloudFiles, createMemoryCloudStorage as createFilesStorage } from '../src/cloud/fakeCloudFiles.ts';
import { createFakeCloudRows, createMemoryCloudStorage } from '../src/cloud/fakeCloudRows.ts';
import type { CloudProjectRows } from '../src/cloud/cloudRows.ts';
import { createSyncedCloudRepository } from '../src/cloud/syncedCloudRepository.ts';
import { registerCloudSync } from '../src/cloud/cloudSync.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import { collectAssetIdsFromNode } from '../src/utils/pageClipboard.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';
import { uploadToCloud } from '../src/workspace/uploadToCloud.ts';
import { rowMenuItems } from '../src/components/workspace/rowActions.ts';
import type { WorkspaceRow } from '../src/workspace/workspaceRows.ts';
import { uploadNotice } from '../src/workspace/uploadToCloud.ts';
import { createFakeNetwork, createManualTimers } from './helpers/cloudSyncFakes.ts';

const png = () => new Blob([new Uint8Array([137, 80, 78, 71, 1, 2, 3])], { type: 'image/png' });
const asset = (id: string, projectId: string): AssetRecord => ({ id, projectId, mimeType: 'image/png', blob: png(), fileName: 'a.png', width: 40, height: 30, createdAt: 5 });

const localProject = (id: string, location: ProjectRecord['location']): ProjectRecord => {
  const seed = createSeedProject();
  const pageId = Object.keys(seed.pages)[0];
  return {
    ...seed.project,
    id,
    name: 'My map',
    boards: seed.boards,
    pages: Object.fromEntries(Object.entries(seed.pages).map(([pid, page]) => [pid, { ...page, projectId: id }])),
    nodes: { n1: { id: 'n1', type: 'image', pageId, position: { x: 0, y: 0 }, data: { label: '', assetId: 'img-1' } } as never },
    edges: {},
    location,
    createdAt: 1,
    updatedAt: 1,
  } as ProjectRecord;
};

describe('#324 upload to cloud', () => {
  let database: CreativeNeuroDB;
  let rowsStorage = createMemoryCloudStorage();
  let filesStorage = createFilesStorage();
  let network = createFakeNetwork(true);
  let cloudDown = false;
  let removeFails = false;

  const cloudRows = () => createFakeCloudRows({ storage: rowsStorage, currentUserId: () => 'alice' });
  const cloudFiles = () => createFakeCloudFiles({ storage: filesStorage, currentUserId: () => 'alice' });

  beforeEach(async () => {
    // The app's own database: the row menu uses it.
    database = db;
    await Promise.all([db.projects.clear(), db.assets.clear(), db.summaries.clear(), db.cloudCache.clear()]);
    rowsStorage = createMemoryCloudStorage();
    filesStorage = createFilesStorage();
    network = createFakeNetwork(true);
    cloudDown = false;
    removeFails = false;
    const base = cloudRows();
    const guard = <T>(run: () => Promise<T>) => async () => {
      if (cloudDown) throw new Error('network error');
      return run();
    };
    const rows: CloudProjectRows = {
      get: (id) => guard(() => base.get(id))(),
      list: () => guard(() => base.list())(),
      insert: (row) => guard(() => base.insert(row))(),
      upsert: (row) => guard(() => base.upsert(row))(),
      remove: async (id) => {
        if (removeFails) throw new Error('network error');
        return base.remove(id);
      },
    };
    const repository = createSyncedCloudRepository({ rows, database, network, timers: createManualTimers(), currentUserId: () => 'alice' });
    registerCloudRepository(repository);
    registerCloudSync(repository.sync);
    registerCloudAssets(createCloudAssetStore(cloudFiles(), () => 'alice'));
  });
  afterEach(() => {
    registerCloudRepository(null);
    registerCloudAssets(null);
    registerCloudSync(null);
  });

  async function seedLocal(location: ProjectRecord['location']) {
    await repositoryFor(database).save(localProject('local-1', location));
    await saveAsset(asset('img-1', 'local-1'), database);
  }
  const upload = () => uploadToCloud({ database, projectId: 'local-1', isOnline: () => network.isOnline() });

  it.each([
    ['Draft', { kind: 'draft' as const }],
    ['File', { kind: 'file' as const, fileName: 'My map.neuro.json' }],
  ])('a %s project becomes a new cloud project with the same content, Pages and images; the local one stays', async (_label, location) => {
    await seedLocal(location);
    const result = await upload();
    expect(result.status).toBe('uploaded');
    if (result.status !== 'uploaded') return;
    expect(result.cloudId).not.toBe('local-1');

    const row = await cloudRows().get(result.cloudId);
    const cloud = (await repositoryFor(database).load(result.cloudId))!;
    expect(row?.name).toBe('My map');
    expect(cloud.location).toEqual({ kind: 'cloud' });
    expect(Object.keys(cloud.pages)).toHaveLength(Object.keys(localProject('x', location).pages).length);
    expect(Object.values(cloud.pages).every((p) => p.projectId === result.cloudId)).toBe(true);

    const ids = new Set<string>();
    for (const node of Object.values(cloud.nodes)) collectAssetIdsFromNode(node, ids);
    const [newAssetId] = [...ids];
    expect(newAssetId).toBeDefined();
    expect(newAssetId).not.toBe('img-1');
    const image = await getAsset(newAssetId, result.cloudId, database);
    expect(image?.blob?.size).toBe(7);
    expect(image?.projectId).toBe(result.cloudId);

    // The local project and its image are untouched.
    const local = (await repositoryFor(database).load('local-1'))!;
    expect(local.location).toEqual(location);
    expect(local.id).toBe('local-1');
    expect((await getAsset('img-1', 'local-1', database))?.blob?.size).toBe(7);
  });

  it('is synced (not waiting in the cache) after a successful upload', async () => {
    await seedLocal({ kind: 'draft' });
    const result = await upload();
    if (result.status !== 'uploaded') throw new Error('expected uploaded');
    expect((await database.cloudCache.get(result.cloudId))?.dirty).toBe(false);
  });

  it('offline: refused up front with nothing created anywhere', async () => {
    await seedLocal({ kind: 'draft' });
    network.set(false);
    expect(await upload()).toEqual({ status: 'failed', reason: 'offline' });
    expect(await cloudRows().list()).toEqual([]);
    expect(await cloudFiles().list('alice/')).toEqual([]);
    expect((await database.cloudCache.toArray())).toEqual([]);
  });

  it('a cloud error leaves no cloud project, no cloud images and nothing queued to upload later', async () => {
    await seedLocal({ kind: 'draft' });
    cloudDown = true;
    removeFails = true;
    expect(await upload()).toEqual({ status: 'failed', reason: 'error' });
    cloudDown = false;
    expect(await cloudRows().list()).toEqual([]);
    expect(await cloudFiles().list('alice/')).toEqual([]);
    expect(await database.cloudCache.toArray()).toEqual([]);
    // The local project survives the failure.
    expect((await repositoryFor(database).load('local-1'))?.location).toEqual({ kind: 'draft' });
  });

  it('a project that no longer exists is reported, not uploaded', async () => {
    expect(await upload()).toEqual({ status: 'failed', reason: 'not-found' });
  });

  describe('menus', () => {
    const row = (location: WorkspaceRow['location']): WorkspaceRow => ({ key: 'k', zone: 'drafts', projectId: 'local-1', name: 'My map', description: '', modifiedAt: 1, openedAt: null, location, isOpenHere: false } as WorkspaceRow);
    const labels = (location: WorkspaceRow['location']) =>
      rowMenuItems({ row: row(location), testId: 't', open: () => {}, ensureProjectId: async () => 'local-1', refreshAll: () => {} }).map((i) => i.testId);

    it('Draft and File rows offer Upload to cloud; a Cloud row does not', () => {
      expect(labels('draft')).toContain('t-menu-upload');
      expect(labels('file')).toContain('t-menu-upload');
      expect(labels('cloud')).not.toContain('t-menu-upload');
    });

    it('choosing it uploads and leaves a notice that names the new cloud project', async () => {
      await seedLocal({ kind: 'draft' });
      const item = rowMenuItems({ row: row('draft'), testId: 't', open: () => {}, ensureProjectId: async () => 'local-1', refreshAll: () => {} }).find((i) => i.testId === 't-menu-upload')!;
      uploadNotice.set(null);
      item.onSelect();
      await vi.waitFor(() => expect(uploadNotice.get()).not.toBeNull());
      const notice = uploadNotice.get()!;
      expect(notice).toMatchObject({ kind: 'uploaded' });
      if (notice.kind === 'uploaded') expect(await cloudRows().get(notice.cloudId)).not.toBeNull();
    });
  });
});
