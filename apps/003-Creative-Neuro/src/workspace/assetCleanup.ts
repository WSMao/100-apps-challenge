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

import { repositoryFor, type CreativeNeuroDB } from '../db/index.ts';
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
