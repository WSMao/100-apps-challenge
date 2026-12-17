/**
 * Removes image assets that no project uses any more (#128).
 *
 * Runs at start-up rather than when an image node is deleted, so undo can still bring the image back
 * during the session; and only when no other tab is open, since another tab's undo history may still
 * need an image its saved project no longer references. It errs on keeping (#168):
 * - nothing is swept when any stored project cannot be read (its images would look unused);
 * - what this tab shows is read right before deleting, so an image added meanwhile is kept;
 * - assets created in the last hour are kept (their node may not be saved yet).
 */

import { repositoryFor, type CreativeNeuroDB, type ProjectRepository } from '../db/index.ts';
import type { CloudAssetStore } from '../cloud/cloudAssets.ts';
import { collectAssetIdsFromNode } from '../utils/pageClipboard.ts';

const RECENT_ASSET_MS = 60 * 60 * 1000;

export async function sweepUnreferencedAssets(
  database: CreativeNeuroDB,
  {
    referencedInMemory,
    otherTabsOpen,
    now = Date.now(),
  }: {
    /** Assets used by what this tab shows; called right before deleting. */
    referencedInMemory: () => Set<string>;
    otherTabsOpen: () => Promise<boolean>;
    now?: number;
  }
): Promise<string[]> {
  if (await otherTabsOpen()) return [];

  const repo = repositoryFor(database);
  const storedIds = (await database.projects.toCollection().primaryKeys()) as string[];
  const referenced = new Set<string>();
  for (const id of storedIds) {
    const record = await repo.load(id);
    if (!record) return []; // unreadable project: its images can't be told apart from unused ones
    for (const node of Object.values(record.nodes)) collectAssetIdsFromNode(node, referenced);
  }

  const assets = await database.assets.toArray();
  for (const id of referencedInMemory()) referenced.add(id);
  const unreferenced = assets
    .filter((asset) => !referenced.has(asset.id) && now - (asset.createdAt ?? 0) > RECENT_ASSET_MS)
    .map((asset) => asset.id);
  for (const id of unreferenced) await database.assets.delete(id); // the local table only
  return unreferenced;
}

/**
 * Removes cloud image files no cloud project uses (review fix for #275): leftovers of failed deletes, of images
 * removed from a project, of projects deleted on another device. Even more careful than the local sweep, because a
 * wrong delete cannot be undone and the cloud has other writers:
 * - nothing runs while another tab is open or an upload is pending (`isIdle`);
 * - nothing runs when the cloud project list cannot be read, and a project that cannot be read is skipped whole;
 * - a project's references come from its latest record (this device's cache first), plus what this tab shows;
 * - files made in the last hour, or with no details file yet (an upload in progress), are kept;
 * - a folder of an unknown project is only cleaned when the project is in neither the cloud nor this device's cache.
 */
export async function sweepUnreferencedCloudFiles(
  database: CreativeNeuroDB,
  {
    store,
    cloud,
    referencedInMemory,
    otherTabsOpen,
    isIdle,
    now = Date.now(),
  }: {
    store: Pick<CloudAssetStore, 'projectIds' | 'describe' | 'remove'>;
    cloud: ProjectRepository;
    referencedInMemory: () => Set<string>;
    otherTabsOpen: () => Promise<boolean>;
    isIdle: () => boolean;
    now?: number;
  }
): Promise<string[]> {
  if ((await otherTabsOpen()) || !isIdle()) return [];
  let listed: string[];
  try {
    listed = (await cloud.list()).map((summary) => summary.id);
  } catch {
    return []; // offline or refused: every file would look unused
  }
  const known = new Set(listed);
  const cachedIds = new Set((await database.cloudCache.toArray()).filter((entry) => !entry.gone).map((entry) => entry.id));
  const removed: string[] = [];
  for (const projectId of await store.projectIds()) {
    const referenced = new Set<string>();
    if (known.has(projectId) || cachedIds.has(projectId)) {
      const record = await cloud.load(projectId);
      if (!record) continue; // unreadable (or offline): its images can't be told apart from unused ones
      for (const node of Object.values(record.nodes)) collectAssetIdsFromNode(node, referenced);
    }
    for (const id of referencedInMemory()) referenced.add(id);
    if (!isIdle()) return removed; // an edit started meanwhile
    for (const { id, createdAt } of await store.describe(projectId)) {
      if (referenced.has(id) || createdAt === null || now - createdAt <= RECENT_ASSET_MS) continue;
      await store.remove(projectId, id);
      removed.push(id);
    }
  }
  return removed;
}
