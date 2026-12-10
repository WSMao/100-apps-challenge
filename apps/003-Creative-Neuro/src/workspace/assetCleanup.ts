/**
 * Removes image assets that no project uses any more (#128).
 *
 * Runs at start-up rather than when an image node is deleted, so undo can still bring the image back
 * during the session; and only when no other tab is open, since another tab's undo history may still
 * need an image its saved project no longer references.
 */

import { deleteAsset, repositoryFor, type CreativeNeuroDB } from '../db/index.ts';
import { collectAssetIdsFromNode } from '../utils/pageClipboard.ts';

export async function sweepUnreferencedAssets(
  database: CreativeNeuroDB,
  {
    referencedInMemory,
    otherTabsOpen,
  }: { referencedInMemory: Set<string>; otherTabsOpen: () => Promise<boolean> }
): Promise<string[]> {
  if (await otherTabsOpen()) return [];

  const referenced = new Set(referencedInMemory);
  const repo = repositoryFor(database);
  for (const { id } of await repo.list()) {
    const record = await repo.load(id);
    for (const node of Object.values(record?.nodes ?? {})) collectAssetIdsFromNode(node, referenced);
  }

  const assetIds = (await database.assets.toCollection().primaryKeys()) as string[];
  const unreferenced = assetIds.filter((id) => !referenced.has(id));
  for (const id of unreferenced) await deleteAsset(id, database);
  return unreferenced;
}
