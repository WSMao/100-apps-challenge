/**
 * Duplicate from a Workspace row (#175): a new draft "<name> copy" (in the interface language) with the same content. Images get
 * their own copies, so deleting either project (which deletes its images) leaves the other intact.
 */

import {
  flushAutoSave,
  projectWriteTables,
  getAsset,
  repositoryFor,
  saveAsset,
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

  // One transaction: a failure part-way leaves no copied images without their project (#177).
  return database.transaction('rw', [database.assets, ...projectWriteTables(database)], async () => {
    const remap = new Map<string, string>();
    for (const assetId of assetIds) {
      const asset = await getAsset(assetId, database);
      if (!asset) continue;
      const copiedId = newId('asset');
      await saveAsset({ ...asset, id: copiedId, projectId: copyId, createdAt: Date.now() }, database);
      remap.set(assetId, copiedId);
    }
    for (const node of Object.values(nodes)) remapNodeAssetIds(node, remap);

    const now = Date.now();
    const copy: ProjectRecord = {
      ...source,
      id: copyId,
      name: messages().workspace.copyName(source.name),
      pages: Object.fromEntries(Object.entries(source.pages).map(([id, page]) => [id, { ...page, projectId: copyId }])),
      nodes,
      location: { kind: 'draft' },
      createdAt: now,
      updatedAt: now,
    };
    await repo.save(copy);
    return copyId;
  });
}
