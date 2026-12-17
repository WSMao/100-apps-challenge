/**
 * #320 — One place chooses the backend: `repositoryFor(database)` sends every project to the local
 * database or the cloud by its Project Location, so callers never know which one they use.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CreativeNeuroDB, repositoryFor, registerCloudRepository, type ProjectRecord } from '../src/db/index.ts';
import { createCloudProjectRepository } from '../src/cloud/cloudProjectRepository.ts';
import { createFakeCloudRows, createMemoryCloudStorage } from '../src/cloud/fakeCloudRows.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { ProjectLocation } from '../src/types/index.ts';

const record = (id: string, name: string, location: ProjectLocation): ProjectRecord => {
  const seed = createSeedProject();
  return { ...seed.project, id, name, boards: seed.boards, pages: seed.pages, nodes: seed.nodes, edges: seed.edges, location };
};

describe('#320 routing projects to their Project Location', () => {
  let database: CreativeNeuroDB;
  let cloud: ReturnType<typeof createCloudProjectRepository>;
  let userId: string | null;

  beforeEach(() => {
    database = new CreativeNeuroDB();
    userId = 'alice';
    cloud = createCloudProjectRepository(createFakeCloudRows({ storage: createMemoryCloudStorage(), currentUserId: () => userId }));
    registerCloudRepository(cloud);
  });
  afterEach(() => registerCloudRepository(null));

  it('saves, loads, lists and deletes drafts, files and cloud projects through one repository', async () => {
    const repo = repositoryFor(database);
    await repo.save(record('d1', 'Draft', { kind: 'draft' }));
    await repo.save(record('f1', 'File', { kind: 'file', fileName: 'f.neuro.json' }));
    await repo.save(record('c1', 'Cloud', { kind: 'cloud' }));

    expect((await repo.list()).map((s) => [s.id, s.locationKind]).sort()).toEqual([
      ['c1', 'cloud'],
      ['d1', 'draft'],
      ['f1', 'file'],
    ]);
    expect((await repo.load('c1'))?.location).toEqual({ kind: 'cloud' });
    expect((await repo.load('d1'))?.name).toBe('Draft');

    // The cloud project lives in the cloud, not in IndexedDB.
    expect(await database.projects.get('c1')).toBeUndefined();
    expect((await cloud.list()).map((s) => s.id)).toEqual(['c1']);

    await repo.delete('c1');
    await repo.delete('d1');
    expect((await repo.list()).map((s) => s.id)).toEqual(['f1']);
    expect(await cloud.list()).toEqual([]);
  });

  it('a cloud project of another account is not listed and cannot be opened', async () => {
    const repo = repositoryFor(database);
    await repo.save(record('c1', 'Alice cloud', { kind: 'cloud' }));
    userId = 'bob';
    expect((await repo.list()).map((s) => s.id)).toEqual([]);
    expect(await repo.load('c1')).toBeNull();
  });

  it('keeps listing local projects when the cloud cannot be reached', async () => {
    const repo = repositoryFor(database);
    await repo.save(record('d1', 'Draft', { kind: 'draft' }));
    userId = null; // the cloud refuses everything
    expect((await repo.list()).map((s) => s.id)).toEqual(['d1']);
    expect(await repo.load('d1')).not.toBeNull();
  });

  it('reports a failed cloud save to the caller instead of swallowing it', async () => {
    userId = null;
    await expect(repositoryFor(database).save(record('c1', 'Cloud', { kind: 'cloud' }))).rejects.toThrow();
  });

  it('works with no cloud at all', async () => {
    registerCloudRepository(null);
    const repo = repositoryFor(database);
    await repo.save(record('d1', 'Draft', { kind: 'draft' }));
    expect((await repo.list()).map((s) => s.id)).toEqual(['d1']);
    expect(await repo.load('missing')).toBeNull();
  });
});
