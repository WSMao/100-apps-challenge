/** The app's wiring of `deleteMyAccount` (#326): Supabase configured -> the server function; otherwise the fake cloud of this browser. */
import { getAuth, getSupabaseClient } from '../auth/index.ts';
import { db } from '../db/index.ts';
import { createBrowserCloudStorage } from '../cloud/fakeCloudRows.ts';
import { createBrowserCloudFilesStorage } from '../cloud/fakeCloudFiles.ts';
import { clearFakeCloudOf } from '../cloud/fakeCloudAccount.ts';
import { deleteMyAccount } from './deleteAccount.ts';

export function deleteAccountInApp(): Promise<void> {
  const mode = getSupabaseClient() ? 'server' : 'fake';
  return deleteMyAccount({
    auth: getAuth(),
    database: db,
    fetch: (input, init) => fetch(input, init),
    mode,
    clearFakeCloud: (userId) => clearFakeCloudOf(userId, { rows: createBrowserCloudStorage(), files: createBrowserCloudFilesStorage() }),
  });
}
