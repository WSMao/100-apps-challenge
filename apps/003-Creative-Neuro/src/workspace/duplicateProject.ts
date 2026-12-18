/**
 * Duplicate from a Workspace row (#175): a new draft "<name> copy" (in the interface language) with the same content. Images get
 * their own copies, so deleting either project (which deletes its images) leaves the other intact.
 */

import {
  flushAutoSave,
  copyAssets,
  deleteAsset,
  projectWriteTables,
  repositoryFor,
  type CreativeNeuroDB,
  type ProjectRecord,
} from '../db/index.ts';
import type { BoundProjectStore } from '../store/projectStore.ts';
import { collectAssetIdsFromNode, remapNodeAssetIds } from '../utils/pageClipboard.ts';
import { messages } from '../i18n/index.ts';

const newId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** Resolves to the new draft's id; null when the project no longer exists. */
export async function duplicateProject(
  database: CreativeNeuroDB,
  projectId: string,
  /** This tab's store: the project open here is saved first, so its latest edit is copied (#178). */
  store?: BoundProjectStore
): Promise<string | null> {
  if (store && store.getState().project.id === projectId) await flushAutoSave(store, database);
  const repo = repositoryFor(database);
  const source = await repo.load(projectId);
  if (!source) return null;

  const copyId = newId('proj');
  const nodes = structuredClone(source.nodes);
  const assetIds = new Set<string>();
  for (const node of Object.values(nodes)) collectAssetIdsFromNode(node, assetIds);

  const buildCopy = (remap: Map<string, string>): ProjectRecord => {
    for (const node of Object.values(nodes)) remapNodeAssetIds(node, remap);
    const now = Date.now();
    return {
      ...source,
      id: copyId,
      name: messages().workspace.copyName(source.name),
      pages: Object.fromEntries(Object.entries(source.pages).map(([id, page]) => [id, { ...page, projectId: copyId }])),
      nodes,
      location: { kind: 'draft' },
      createdAt: now,
      updatedAt: now,
    };
  };

  // Local to local: one transaction, so a failure part-way leaves no copied images without their project (#177).
  if (await database.projects.get(projectId)) {
    const copiedIds = new Map<string, string>();
    try {
      return await database.transaction('rw', [database.assets, ...projectWriteTables(database)], async () => {
        for (const [from, to] of await copyAssets(assetIds, projectId, copyId, database, () => newId('asset'))) copiedIds.set(from, to);
        await repo.save(buildCopy(copiedIds));
        return copyId;
      });
    } catch (error) {
      // The database rolls the transaction back; the in-memory fallback of a browser without IndexedDB cannot.
      for (const copiedId of copiedIds.values()) await deleteAsset(copiedId, copyId, database).catch(() => undefined);
      throw error;
    }
  }

  // A cloud source: its images are in cloud storage, which a database transaction cannot span. Images are copied
  // first; a failure part-way deletes the copies again.
  const remap = await copyAssets(assetIds, projectId, copyId, database, () => newId('asset'));
  try {
    await repo.save(buildCopy(remap));
    return copyId;
  } catch (error) {
    for (const copiedId of remap.values()) await deleteAsset(copiedId, copyId, database).catch(() => undefined);
    throw error;
  }
}
