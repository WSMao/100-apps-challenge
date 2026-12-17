/** The app's wiring of `signOutOfThisDevice`: warns with the translated message when edits are not uploaded yet. */
import { getAuth } from '../auth/index.ts';
import { db } from '../db/index.ts';
import { getCloudSync } from '../cloud/cloudSync.ts';
import { messages } from '../i18n/index.ts';
import { signOutOfThisDevice } from './signOut.ts';

export function signOutInApp(): Promise<boolean> {
  return signOutOfThisDevice({
    auth: getAuth(),
    database: db,
    hasUnsynced: () => getCloudSync()?.hasUnsynced() ?? false,
    forgetSyncState: () => getCloudSync()?.forgetAccount(),
    confirmDiscard: () => window.confirm(messages().auth.signOutUnsyncedWarning),
  });
}
