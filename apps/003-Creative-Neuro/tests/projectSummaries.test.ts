/**
 * #129 — Listing projects reads light summaries, not every project's full content.
 * Public seams: the repository (save / list / delete) on an in-memory CreativeNeuroDB, observed at the
 * IndexedDB boundary by counting full-record reads.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { CreativeNeuroDB, repositoryFor, type ProjectRecord } from '../src/db/index.ts';
import { createSeedProject } from '../src/store/seedData.ts';

const record = (id: string, name: string, location: ProjectRecord['location'] = { kind: 'draft' }): ProjectRecord => {
  const seed = createSeedProject();
  return { ...seed.project, id, name, boards: seed.boards, pages: seed.pages, nodes: seed.nodes, edges: seed.edges, location };
};

describe('#129 project summaries', () => {
  let database: CreativeNeuroDB;
  let fullReads: number;

  beforeEach(() => {
    database = new CreativeNeuroDB();
    fullReads = 0;
    const toArray = database.projects.toArray.bind(database.projects);
    const get = database.projects.get.bind(database.projects);
    database.projects.toArray = (() => {
      fullReads += 1;
      return toArray();
    }) as typeof database.projects.toArray;
    database.projects.get = ((key: string) => {
      fullReads += 1;
      return get(key);
    }) as typeof database.projects.get;
  });

  it('lists projects without reading their full content', async () => {
    const repo = repositoryFor(database);
    await repo.save(record('a', 'Alpha'));
    await repo.save(record('b', 'Beta', { kind: 'file', fileName: 'beta.neuro.json' }));
    fullReads = 0;

    const summaries = await repo.list();
    expect(fullReads).toBe(0);
    expect(summaries.map((s) => [s.id, s.name, s.locationKind]).sort()).toEqual([
      ['a', 'Alpha', 'draft'],
      ['b', 'Beta', 'file'],
    ]);
    expect(summaries[0].pageCount).toBe(createSeedProject().project.pageIds.length);
  });

  it('keeps summaries in step with saves and deletes', async () => {
    const repo = repositoryFor(database);
    await repo.save(record('a', 'Alpha'));
    await repo.save({ ...record('a', 'Alpha renamed'), updatedAt: 42 });
    expect(await repo.list()).toMatchObject([{ id: 'a', name: 'Alpha renamed', updatedAt: 42 }]);

    await repo.delete('a');
    expect(await repo.list()).toEqual([]);
  });

  it('builds missing summaries for projects stored before summaries existed (upgrade)', async () => {
    await database.projects.put(record('old', 'From version 2'));
    const summaries = await repositoryFor(database).list();
    expect(summaries.map((s) => s.name)).toEqual(['From version 2']);

    fullReads = 0;
    await repositoryFor(database).list();
    expect(fullReads).toBe(0); // built once, then kept
  });

  it('drops summaries whose project is gone', async () => {
    const repo = repositoryFor(database);
    await repo.save(record('a', 'Alpha'));
    await database.projects.delete('a'); // removed without going through the repository
    expect(await repo.list()).toEqual([]);
  });
});
