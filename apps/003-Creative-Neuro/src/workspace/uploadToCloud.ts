/**
 * Upload to cloud (#324, ADR-0010 point 2): a local Draft or File project becomes a NEW cloud project
 * (new id) with the same content, Pages and images. The local project and its `.neuro.json` file are
 * never touched; from then on the cloud project is the master.
 *
 * Offline is refused up front (nothing is created). A failure part-way removes whatever was created
 * (copied images, the row, the cache entry), so no half-uploaded cloud project is left behind.
 */

import {
  flushAutoSave,
  copyAssets,
  deleteAsset,
  getAssetsForProject,
  declareCloudProject,
  forgetCloudProject,
  repositoryFor,
  type CreativeNeuroDB,
  type ProjectRecord,
} from '../db/index.ts';
import type { BoundProjectStore } from '../store/projectStore.ts';
import { getCloudSync } from '../cloud/cloudSync.ts';
import { collectAssetIdsFromNode, remapNodeAssetIds } from '../utils/pageClipboard.ts';
import { observableValue } from '../utils/observableValue.ts';

export type UploadResult =
  | { status: 'uploaded'; cloudId: string; name: string }
  | { status: 'failed'; reason: 'offline' | 'not-found' | 'unavailable' | 'error' };

export interface UploadDeps {
  database: CreativeNeuroDB;
  projectId: string;
  /** This tab's store: the project open here is saved first, so its latest edit is uploaded. */
  store?: BoundProjectStore;
  isOnline?: () => boolean;
}

const newId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export async function uploadToCloud({ database, projectId, store, isOnline = () => navigator.onLine !== false }: UploadDeps): Promise<UploadResult> {
  const sync = getCloudSync();
  if (!sync) return { status: 'failed', reason: 'unavailable' };
  if (!isOnline()) return { status: 'failed', reason: 'offline' };

  if (store && store.getState().project.id === projectId) await flushAutoSave(store, database);
  const repo = repositoryFor(database);
  const source = await repo.load(projectId);
  if (!source) return { status: 'failed', reason: 'not-found' };

  const cloudId = newId('proj');
  const nodes = structuredClone(source.nodes);
  const assetIds = new Set<string>();
  for (const node of Object.values(nodes)) collectAssetIdsFromNode(node, assetIds);

  declareCloudProject(cloudId);
  try {
    const remap = await copyAssets(assetIds, projectId, cloudId, database, () => newId('asset'));
    for (const node of Object.values(nodes)) remapNodeAssetIds(node, remap);
    const now = Date.now();
    const record: ProjectRecord = {
      ...source,
      id: cloudId,
      pages: Object.fromEntries(Object.entries(source.pages).map(([id, page]) => [id, { ...page, projectId: cloudId }])),
      nodes,
      location: { kind: 'cloud' },
      createdAt: now,
      updatedAt: now,
    };
    await repo.save(record);
    // Saving to the cloud never throws on a failed upload (the edit waits in the cache), so check it arrived.
    await sync.whenIdle();
    if (sync.status(cloudId) !== 'synced') throw new Error('The cloud did not accept the project.');
    return { status: 'uploaded', cloudId, name: source.name };
  } catch (error) {
    console.warn('[UploadToCloud] Upload failed, removing what was created:', error);
    await rollback(database, cloudId);
    return { status: 'failed', reason: 'error' };
  }
}

/** Best effort: each step may fail again (the cloud is likely down); the cache entry always goes so nothing uploads later. */
async function rollback(database: CreativeNeuroDB, cloudId: string): Promise<void> {
  await repositoryFor(database).delete(cloudId).catch(() => undefined);
  await database.cloudCache.delete(cloudId).catch(() => undefined);
  // Lists what is in the new project's image folder, so a copy that failed half-way is removed too.
  const leftovers = await getAssetsForProject(cloudId, database).catch(() => []);
  for (const { id } of leftovers) await deleteAsset(id, cloudId, database).catch(() => undefined);
  forgetCloudProject(cloudId);
}

/** What the last upload did, shown as a notice with a way to open the new project (#324). */
export type UploadNotice =
  | { kind: 'uploaded'; name: string; cloudId: string }
  | { kind: 'failed'; name: string; reason: 'offline' | 'not-found' | 'unavailable' | 'error' };

export const uploadNotice = observableValue<UploadNotice | null>(null);
export const clearUploadNotice = (): void => uploadNotice.set(null);

/** Runs the upload and records the notice. */
export async function uploadAndNotify(deps: UploadDeps & { name: string }): Promise<UploadResult> {
  const result = await uploadToCloud(deps);
  uploadNotice.set(
    result.status === 'uploaded'
      ? { kind: 'uploaded', name: deps.name, cloudId: result.cloudId }
      : { kind: 'failed', name: deps.name, reason: result.reason }
  );
  return result;
}
