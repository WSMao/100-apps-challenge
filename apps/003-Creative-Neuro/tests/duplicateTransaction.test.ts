/**
 * Review fix (#275): Duplicate of a local project is one database transaction again (a failure rolls back the
 * copied images with it). Only a cloud source, whose images live outside the database, uses copy-then-compensate.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CreativeNeuroDB, repositoryFor, saveAsset } from '../src/db/index.ts';
import { duplicateProject } from '../src/workspace/duplicateProject.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';

const withImage = (id: string): ProjectRecord => {
  const seed = createSeedProject();
  const pageId = Object.keys(seed.pages)[0];
  return {
    ...seed.project, id, name: id, boards: seed.boards, pages: seed.pages, edges: {},
    nodes: { img: { id: 'img', type: 'image', pageId, position: { x: 0, y: 0 }, data: { label: '', assetId: 'asset-1' } } },
    location: { kind: 'draft' },
  } as unknown as ProjectRecord;
};

describe('duplicate a local project', () => {
  let database: CreativeNeuroDB;
  let transactions: unknown[][];

  beforeEach(async () => {
    database = new CreativeNeuroDB();
    transactions = [];
    const original = database.transaction.bind(database) as (...args: unknown[]) => Promise<unknown>;
    (database as unknown as { transaction: (...args: unknown[]) => Promise<unknown> }).transaction = (...args) => {
      transactions.push(args);
      return original(...args);
    };
    await repositoryFor(database).save(withImage('orig'));
    await saveAsset({ id: 'asset-1', projectId: 'orig', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==', createdAt: 1 }, database);
    transactions.length = 0;
  });

  it('copies the images and the project inside ONE transaction that spans the assets and the project tables', async () => {
    const copyId = await duplicateProject(database, 'orig');
    expect(copyId).toBeTruthy();
    const spanning = transactions.filter((args) => {
      const tables = args[1] as unknown[];
      return Array.isArray(tables) && tables.includes(database.assets) && tables.includes(database.projects);
    });
    expect(spanning).toHaveLength(1);
    expect((await database.assets.toArray()).filter((a) => a.projectId === copyId)).toHaveLength(1);
  });

  it('a failure while saving the copy leaves no copied images behind', async () => {
    const projects = database.projects;
    const put = projects.put.bind(projects);
    (projects as unknown as { put: typeof projects.put }).put = (async (record: ProjectRecord) => {
      if (record.id !== 'orig') throw new Error('disk full');
      return put(record);
    }) as typeof projects.put;
    await expect(duplicateProject(database, 'orig')).rejects.toThrow('disk full');
    expect((await database.assets.toArray()).map((a) => a.projectId)).toEqual(['orig']);
  });
});
