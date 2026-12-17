/**
 * The app's cloud Project Repository (#320). Supabase configured: the real database, as the
 * signed-in user. Not configured (dev server, E2E build): a fake database kept in localStorage that
 * only shows the signed-in account its own projects. `main.tsx` registers it with the db module.
 */
import { getAuth, getSupabaseClient } from '../auth/index.ts';
import { db, type ProjectRepository } from '../db/index.ts';
import { registerCloudSync } from './cloudSync.ts';
import { createBrowserNetworkMonitor } from './networkMonitor.ts';
import { createSyncedCloudRepository } from './syncedCloudRepository.ts';
import { createBrowserCloudStorage, createFakeCloudRows } from './fakeCloudRows.ts';
import { createSupabaseCloudRows } from './supabaseCloudRows.ts';
import { createCloudAssetStore, type CloudAssetStore } from './cloudAssets.ts';
import { createBrowserCloudFilesStorage, createFakeCloudFiles } from './fakeCloudFiles.ts';
import { createSupabaseCloudFiles, type SupabaseStorageClient } from './supabaseCloudFiles.ts';
import type { CloudProjectRows } from './cloudRows.ts';

/** Null in a production build with no Supabase configured: there is no cloud then (sign-in is refused too). */
export function createAppCloudRepository(): ProjectRepository | null {
  const client = getSupabaseClient();
  if (!client && !import.meta.env.DEV && import.meta.env.MODE !== 'e2e') return null;
  const rows: CloudProjectRows = client
    ? createSupabaseCloudRows(client as unknown as Parameters<typeof createSupabaseCloudRows>[0])
    : createFakeCloudRows({
        storage: createBrowserCloudStorage(),
        currentUserId: () => {
          const state = getAuth().getState();
          return state.status === 'signedIn' ? state.user.id : null;
        },
      });
  // Edits go to the browser first and upload when online (#323); the sync status is shared with the UI.
  const repository = createSyncedCloudRepository({
    rows,
    database: db,
    network: createBrowserNetworkMonitor(),
    currentUserId: () => {
      const state = getAuth().getState();
      return state.status === 'signedIn' ? state.user.id : null;
    },
  });
  registerCloudSync(repository.sync);
  return repository;
}

/** The images of cloud projects (#321): Supabase Storage, or the fake files without Supabase. Null where there is no cloud. */
export function createAppCloudAssets(): CloudAssetStore | null {
  const client = getSupabaseClient();
  if (!client && !import.meta.env.DEV && import.meta.env.MODE !== 'e2e') return null;
  const currentUserId = () => {
    const state = getAuth().getState();
    return state.status === 'signedIn' ? state.user.id : null;
  };
  const files = client
    ? createSupabaseCloudFiles(client as unknown as SupabaseStorageClient)
    : createFakeCloudFiles({ storage: createBrowserCloudFilesStorage(), currentUserId });
  return createCloudAssetStore(files, currentUserId);
}
