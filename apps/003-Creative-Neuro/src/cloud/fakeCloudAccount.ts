/**
 * Delete account in the fake setup (#326): `pnpm dev` and the E2E build have no server and no Supabase, so
 * "delete this account's cloud data" is done directly on the fake cloud's two storages. Only the given
 * account's rows and files are removed.
 */
import type { CloudStorage } from './fakeCloudRows.ts';

export function clearFakeCloudOf(userId: string, storages: { rows: CloudStorage; files: CloudStorage }): void {
  const rows = JSON.parse(storages.rows.read() ?? '[]') as Array<{ ownerId: string }>;
  storages.rows.write(JSON.stringify(rows.filter((r) => r.ownerId !== userId)));
  const files = JSON.parse(storages.files.read() ?? '{}') as Record<string, string>;
  const kept = Object.fromEntries(Object.entries(files).filter(([path]) => !path.startsWith(`${userId}/`)));
  storages.files.write(JSON.stringify(kept));
}
