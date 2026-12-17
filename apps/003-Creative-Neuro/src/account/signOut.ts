/**
 * Signing out of this device (review fix for #275). The cloud cache holds the account's projects and any edits
 * that never reached the cloud, so on a shared computer signing out must (1) warn when edits would be lost and
 * (2) leave nothing of the account behind: its cloud cache is removed. Local drafts and files stay.
 */
import type { AuthService } from '../auth/types.ts';
import type { CreativeNeuroDB } from '../db/index.ts';
import { removeCloudCacheOf } from './cloudCacheCleanup.ts';

export interface SignOutDeps {
  auth: AuthService;
  database: CreativeNeuroDB;
  hasUnsynced: () => boolean;
  /** Asked only when unsynced edits exist; true = sign out anyway. */
  confirmDiscard: () => boolean | Promise<boolean>;
  /** Forgets the in-memory sync state of the account that just left (its unsynced list, retry timers). */
  forgetSyncState?: () => void;
}

/** Resolves to false when the user declined (nothing changed). */
export async function signOutOfThisDevice(deps: SignOutDeps): Promise<boolean> {
  if (deps.hasUnsynced() && !(await deps.confirmDiscard())) return false;
  const state = deps.auth.getState();
  await deps.auth.signOut();
  if (state.status === 'signedIn') await removeCloudCacheOf(deps.database, state.user.id);
  deps.forgetSyncState?.();
  return true;
}
