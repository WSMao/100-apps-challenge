/** Removes one account's cloud cache from this device (account deletion and sign-out share it). Local projects are never touched. */
import type { CreativeNeuroDB } from '../db/index.ts';

export async function removeCloudCacheOf(database: CreativeNeuroDB, userId: string): Promise<void> {
  for (const entry of await database.cloudCache.toArray()) {
    if (entry.ownerId === userId) await database.cloudCache.delete(entry.id);
  }
}
