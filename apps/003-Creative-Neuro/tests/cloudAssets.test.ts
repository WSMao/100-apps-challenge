/**
 * #321 — Cloud assets: images of a cloud project live in cloud file storage, owner-only.
 * Behaviour through the public asset helpers of the db module (`saveAsset`, `getAsset`, ...), which
 * route by the project's location, with the fake cloud files (the system boundary) behind them.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CreativeNeuroDB, saveAsset, getAsset, deleteAsset, getAssetsForProject, deleteProjectWithAssets, registerCloudRepository, registerCloudAssets, repositoryFor, copyAssets, type AssetRecord } from '../src/db/index.ts';
import { createCloudAssetStore, type CloudFiles } from '../src/cloud/cloudAssets.ts';
import { createFakeCloudFiles, createMemoryCloudStorage } from '../src/cloud/fakeCloudFiles.ts';
import { createCloudProjectRepository } from '../src/cloud/cloudProjectRepository.ts';
import { createFakeCloudRows } from '../src/cloud/fakeCloudRows.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';
import { duplicateProject } from '../src/workspace/duplicateProject.ts';
import { exportProjectAsJsonWithAssets } from '../src/utils/exportUtils.ts';

const png = (name = 'a.png') => new Blob([new Uint8Array([137, 80, 78, 71, 1, 2, 3])], { type: 'image/png' });
const asset = (id: string, projectId: string): AssetRecord => ({ id, projectId, mimeType: 'image/png', blob: png(), fileName: 'a.png', width: 40, height: 30, createdAt: 5 });

function setup(userRef: { id: string | null } = { id: 'user-a' }) {
  const filesStorage = createMemoryCloudStorage();
  const rowsStorage = createMemoryCloudStorage();
  const files = createFakeCloudFiles({ storage: filesStorage, currentUserId: () => userRef.id });
  const store = createCloudAssetStore(files, () => userRef.id);
  const database = new CreativeNeuroDB();
  const rows = createFakeCloudRows({ storage: rowsStorage, currentUserId: () => userRef.id });
  registerCloudRepository(createCloudProjectRepository(rows));
  registerCloudAssets(store);
  return { files, store, database, filesStorage, userRef };
}

const recordOf = (id: string, location: ProjectRecord['location']): ProjectRecord => {
  const seed = createSeedProject();
  return { ...seed.project, id, name: 'P', boards: seed.boards, pages: seed.pages, nodes: seed.nodes, edges: seed.edges, location };
};

async function openCloudProject(database: CreativeNeuroDB, id: string) {
  await repositoryFor(database).save(recordOf(id, { kind: 'cloud' }));
  useProjectStore.getState().setProject(recordOf(id, { kind: 'cloud' }));
}

describe('#321 assets of a cloud project', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => { ctx = setup(); });
  afterEach(() => { registerCloudRepository(null); registerCloudAssets(null); });

  it('saving an image of a cloud project writes it to cloud storage, not to the IndexedDB asset table', async () => {
    await openCloudProject(ctx.database, 'cloud-1');
    await saveAsset(asset('img-1', 'cloud-1'), ctx.database);
    expect(await ctx.database.assets.toArray()).toEqual([]);
    expect(await ctx.files.list('user-a/cloud-1/')).not.toEqual([]);
  });

  it('reading it back returns the same image and its details, without touching the IndexedDB asset table', async () => {
    await openCloudProject(ctx.database, 'cloud-1');
    await saveAsset(asset('img-1', 'cloud-1'), ctx.database);
    const read: string[] = [];
    const originalGet = ctx.database.assets.get.bind(ctx.database.assets);
    ctx.database.assets.get = ((key: string) => (read.push(key), originalGet(key))) as typeof ctx.database.assets.get;
    const back = await getAsset('img-1', 'cloud-1', ctx.database);
    expect(back).toMatchObject({ id: 'img-1', projectId: 'cloud-1', mimeType: 'image/png', fileName: 'a.png', width: 40, height: 30 });
    expect(back?.blob?.size).toBe(7);
    expect(read).toEqual([]);
  });

  it('the image is still there on another device (a fresh app with the same cloud and account)', async () => {
    await openCloudProject(ctx.database, 'cloud-1');
    await saveAsset(asset('img-1', 'cloud-1'), ctx.database);
    const otherDevice = createCloudAssetStore(createFakeCloudFiles({ storage: ctx.filesStorage, currentUserId: () => 'user-a' }), () => 'user-a');
    expect((await otherDevice.get('cloud-1', 'img-1'))?.width).toBe(40);
  });

  it('lists the images of the project and deletes one', async () => {
    await openCloudProject(ctx.database, 'cloud-1');
    await saveAsset(asset('img-1', 'cloud-1'), ctx.database);
    await saveAsset(asset('img-2', 'cloud-1'), ctx.database);
    expect((await getAssetsForProject('cloud-1', ctx.database)).map((a) => a.id).sort()).toEqual(['img-1', 'img-2']);
    await deleteAsset('img-1', 'cloud-1', ctx.database);
    expect(await getAsset('img-1', 'cloud-1', ctx.database)).toBeUndefined();
    expect((await getAssetsForProject('cloud-1', ctx.database)).map((a) => a.id)).toEqual(['img-2']);
  });

  it('deleting the cloud project deletes its images from cloud storage', async () => {
    await openCloudProject(ctx.database, 'cloud-1');
    await saveAsset(asset('img-1', 'cloud-1'), ctx.database);
    useProjectStore.getState().setProject(recordOf('other-draft', { kind: 'draft' }));
    await deleteProjectWithAssets('cloud-1', ctx.database);
    expect(await ctx.files.list('user-a/')).toEqual([]);
    expect(await repositoryFor(ctx.database).load('cloud-1')).toBeNull();
  });

  it('an export of the cloud project still embeds the image as a Data URL', async () => {
    await openCloudProject(ctx.database, 'cloud-1');
    await saveAsset(asset('img-1', 'cloud-1'), ctx.database);
    const state = useProjectStore.getState();
    const pageId = Object.keys(state.pages)[0];
    const withImage = { ...state.nodes, n1: { id: 'n1', type: 'image', pageId, position: { x: 0, y: 0 }, data: { assetId: 'img-1' } } };
    useProjectStore.setState({ nodes: withImage as never });
    const json = await exportProjectAsJsonWithAssets(undefined, ctx.database);
    expect(JSON.parse(json).assets['img-1'].dataUrl).toMatch(/^data:image\/png;base64,/);
  });
});

describe('#321 assets of a local project are unchanged', () => {
  afterEach(() => { registerCloudRepository(null); registerCloudAssets(null); });

  it('a draft’s images stay in IndexedDB and never reach cloud storage', async () => {
    const ctx = setup();
    useProjectStore.getState().setProject(recordOf('draft-1', { kind: 'draft' }));
    await saveAsset(asset('img-1', 'draft-1'), ctx.database);
    expect((await ctx.database.assets.toArray()).map((a) => a.id)).toEqual(['img-1']);
    expect(await ctx.files.list('user-a/')).toEqual([]);
    expect((await getAsset('img-1', 'draft-1', ctx.database))?.id).toBe('img-1');
  });
});

describe('#321 assets are read and deleted by project, not by the open project', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => { ctx = setup(); });
  afterEach(() => { registerCloudRepository(null); registerCloudAssets(null); });

  it('a cloud project\'s image can be read and deleted while a local project is open', async () => {
    await openCloudProject(ctx.database, 'cloud-1');
    await saveAsset(asset('img-c', 'cloud-1'), ctx.database);
    useProjectStore.getState().setProject(recordOf('draft-1', { kind: 'draft' }));
    expect((await getAsset('img-c', 'cloud-1', ctx.database))?.projectId).toBe('cloud-1');
    await deleteAsset('img-c', 'cloud-1', ctx.database);
    expect(await getAsset('img-c', 'cloud-1', ctx.database)).toBeUndefined();
  });

  it('a local project\'s image can be read while a cloud project is open', async () => {
    await saveAsset(asset('img-l', 'draft-1'), ctx.database);
    await openCloudProject(ctx.database, 'cloud-1');
    expect((await getAsset('img-l', 'draft-1', ctx.database))?.projectId).toBe('draft-1');
  });

  it('copies images between any two locations under new ids and returns the id mapping', async () => {
    await repositoryFor(ctx.database).save(recordOf('cloud-1', { kind: 'cloud' }));
    await repositoryFor(ctx.database).save(recordOf('cloud-2', { kind: 'cloud' }));
    await saveAsset(asset('img-l', 'draft-1'), ctx.database);
    await saveAsset(asset('img-c', 'cloud-1'), ctx.database);
    const up = await copyAssets(['img-l', 'missing'], 'draft-1', 'cloud-1', ctx.database);
    expect([...up.keys()]).toEqual(['img-l']);
    expect((await getAsset(up.get('img-l')!, 'cloud-1', ctx.database))?.projectId).toBe('cloud-1');
    const across = await copyAssets(['img-c'], 'cloud-1', 'cloud-2', ctx.database);
    expect((await getAsset(across.get('img-c')!, 'cloud-2', ctx.database))?.projectId).toBe('cloud-2');
    const down = await copyAssets(['img-c'], 'cloud-1', 'draft-2', ctx.database);
    expect((await ctx.database.assets.get(down.get('img-c')!))?.projectId).toBe('draft-2');
    expect(down.get('img-c')).not.toBe('img-c');
    expect(await getAsset('img-c', 'cloud-1', ctx.database)).toBeDefined();
  });

  it('duplicating a cloud project that is not open copies its images into a local draft', async () => {
    const record = recordOf('cloud-1', { kind: 'cloud' });
    const imageNode = Object.values(record.nodes)[0];
    imageNode.data = { ...imageNode.data, assetId: 'img-c' };
    await repositoryFor(ctx.database).save(record);
    await saveAsset(asset('img-c', 'cloud-1'), ctx.database);
    useProjectStore.getState().setProject(recordOf('draft-1', { kind: 'draft' }));
    const copyId = await duplicateProject(ctx.database, 'cloud-1');
    expect(copyId).not.toBeNull();
    const copy = await repositoryFor(ctx.database).load(copyId!);
    const newAssetId = Object.values(copy!.nodes).find((n) => n.data?.assetId)!.data.assetId as string;
    expect(newAssetId).not.toBe('img-c');
    expect((await ctx.database.assets.get(newAssetId))?.projectId).toBe(copyId);
    expect(await getAsset('img-c', 'cloud-1', ctx.database)).toBeDefined();
  });
});

describe('#321 owner-only cloud storage (fake)', () => {
  it('another account cannot read, list, overwrite or delete my images', async () => {
    const me = { id: 'user-a' as string | null };
    const storage = createMemoryCloudStorage();
    const mine = createCloudAssetStore(createFakeCloudFiles({ storage, currentUserId: () => me.id }), () => me.id);
    await mine.put(asset('img-1', 'cloud-1'));
    me.id = 'user-b';
    expect(await mine.get('cloud-1', 'img-1')).toBeNull();
    expect(await mine.list('cloud-1')).toEqual([]);
    await mine.removeProject('cloud-1');
    me.id = 'user-a';
    expect((await mine.get('cloud-1', 'img-1'))?.id).toBe('img-1');
    const raw = createFakeCloudFiles({ storage, currentUserId: () => 'user-b' });
    await expect(raw.put('user-a/cloud-1/img-1', png())).rejects.toThrow();
  });

  it('nobody signed in is refused', async () => {
    const files = createFakeCloudFiles({ storage: createMemoryCloudStorage(), currentUserId: () => null });
    await expect(files.put('x/y/z', png())).rejects.toThrow();
  });
});

describe('review fix: a broken or missing details file does not fail the read of the image', () => {
  const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
  const filesWith = (meta: () => Promise<Blob | null>): CloudFiles => ({
    put: async () => {},
    get: async (path) => (path.endsWith('.meta.json') ? meta() : blob),
    list: async () => [],
    remove: async () => {},
  });
  it.each([
    ['missing', async () => null],
    ['unreadable', async () => { throw new Error('storage hiccup'); }],
    ['not JSON', async () => new Blob(['<html>'])],
  ])('details file %s: the image still reads, with defaults', async (_name, meta) => {
    const store = createCloudAssetStore(filesWith(meta), () => 'u');
    const asset = await store.get('p', 'a');
    expect(asset?.blob).toBeDefined();
    expect(asset).toMatchObject({ id: 'a', projectId: 'p', mimeType: 'image/png', createdAt: 0 });
  });
});
