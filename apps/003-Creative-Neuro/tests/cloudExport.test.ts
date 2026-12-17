/**
 * #326 — Taking your data with you: a cloud project downloads as a `.neuro.json` with its images
 * embedded (importable again), and "export all my data" downloads every cloud project of the account.
 * Behaviour through the public export functions, with the fake cloud (the system boundary) behind them.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CreativeNeuroDB, registerCloudAssets, registerCloudRepository, repositoryFor, saveAsset, type AssetRecord } from '../src/db/index.ts';
import { createCloudAssetStore } from '../src/cloud/cloudAssets.ts';
import { createFakeCloudFiles, createMemoryCloudStorage } from '../src/cloud/fakeCloudFiles.ts';
import { createCloudProjectRepository } from '../src/cloud/cloudProjectRepository.ts';
import { createFakeCloudRows } from '../src/cloud/fakeCloudRows.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';
import { importProjectFromJson } from '../src/utils/exportUtils.ts';
import { exportAllCloudProjects, exportCloudProject } from '../src/workspace/cloudExport.ts';

const png = () => new Blob([new Uint8Array([137, 80, 78, 71, 1, 2, 3])], { type: 'image/png' });
const asset = (id: string, projectId: string): AssetRecord => ({ id, projectId, mimeType: 'image/png', blob: png(), fileName: 'a.png', width: 40, height: 30, createdAt: 5 });

const recordOf = (id: string, name: string, assetId?: string): ProjectRecord => {
  const seed = createSeedProject();
  const pageId = Object.keys(seed.pages)[0];
  const nodes = assetId ? { img: { id: 'img', type: 'image', pageId, position: { x: 0, y: 0 }, data: { label: '', assetId } } } : {};
  return { ...seed.project, id, name, boards: seed.boards, pages: seed.pages, nodes, edges: {}, location: { kind: 'cloud' } } as unknown as ProjectRecord;
};

describe('#326 export cloud projects', () => {
  const user = { id: 'user-a' as string | null };
  let database: CreativeNeuroDB;
  let rowsStorage: ReturnType<typeof createMemoryCloudStorage>;
  let downloads: Array<{ content: string; fileName: string }>;
  const download = (content: string, fileName: string) => void downloads.push({ content, fileName });

  const connect = () => {
    const filesStorage = createMemoryCloudStorage();
    registerCloudRepository(createCloudProjectRepository(createFakeCloudRows({ storage: rowsStorage, currentUserId: () => user.id })));
    registerCloudAssets(createCloudAssetStore(createFakeCloudFiles({ storage: filesStorage, currentUserId: () => user.id }), () => user.id));
  };
  beforeEach(async () => {
    user.id = 'user-a';
    database = new CreativeNeuroDB();
    rowsStorage = createMemoryCloudStorage();
    downloads = [];
    connect();
    const repo = repositoryFor(database);
    await repo.save(recordOf('c1', 'First', 'a1'));
    await saveAsset(asset('a1', 'c1'), database);
    await repo.save(recordOf('c2', 'Second'));
    user.id = 'user-b';
    await repo.save(recordOf('c3', "Someone else's"));
    user.id = 'user-a';
  });
  afterEach(() => {
    registerCloudRepository(null);
    registerCloudAssets(null);
  });

  it('downloads one cloud project as a .neuro.json with its image embedded, importable again', async () => {
    expect(await exportCloudProject('c1', { database, download })).toBe(true);
    expect(downloads.map((d) => d.fileName)).toEqual(['First.neuro.json']);
    const payload = importProjectFromJson(downloads[0].content);
    expect(payload.project.id).toBe('c1');
    expect(payload.project.name).toBe('First');
    expect(payload.assets?.a1.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(payload.assets?.a1).toMatchObject({ width: 40, height: 30, fileName: 'a.png' });
  });

  it('downloads nothing for a project that is not found', async () => {
    expect(await exportCloudProject('nope', { database, download })).toBe(false);
    expect(await exportCloudProject('c3', { database, download })).toBe(false); // another account's
    expect(downloads).toEqual([]);
  });

  it('exports every cloud project of the account, with images, and nobody elses or local ones', async () => {
    await repositoryFor(database).save({ ...recordOf('local-1', 'Local draft'), location: { kind: 'draft' } });
    const count = await exportAllCloudProjects({ database, download });
    expect(count).toBe(2);
    expect(downloads.map((d) => d.fileName).sort()).toEqual(['First.neuro.json', 'Second.neuro.json']);
    const first = importProjectFromJson(downloads.find((d) => d.fileName === 'First.neuro.json')!.content);
    expect(first.assets?.a1.dataUrl).toMatch(/^data:image\/png/);
    expect(downloads.some((d) => d.content.includes("Someone else's") || d.content.includes('Local draft'))).toBe(false);
  });

  it('gives projects with the same name different file names', async () => {
    await repositoryFor(database).save(recordOf('c4', 'First'));
    await exportAllCloudProjects({ database, download });
    const names = downloads.map((d) => d.fileName);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('First.neuro.json');
  });
});
