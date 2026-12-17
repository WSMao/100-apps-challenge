/**
 * The fake cloud file storage (#321) for unit tests, the E2E build and `pnpm dev` while no Supabase
 * project is configured. Files are kept as Data URLs in a small storage (the browser's localStorage,
 * so a few small images only) and, like the real bucket policy, an account only reaches paths that
 * start with its own id; nobody signed in is refused.
 */
import type { CloudFiles } from './cloudAssets.ts';
import { blobToDataUrl, dataUrlToBlob } from '../db/index.ts';
import { createMemoryCloudStorage, type CloudStorage } from './fakeCloudRows.ts';

export { createMemoryCloudStorage };

export function createBrowserCloudFilesStorage(key = 'creative-neuro:fake-cloud-files', target: Window = window): CloudStorage {
  return {
    read: () => target.localStorage.getItem(key),
    write: (value) => target.localStorage.setItem(key, value),
  };
}

export function createFakeCloudFiles(deps: { storage: CloudStorage; currentUserId: () => string | null }): CloudFiles {
  const { storage, currentUserId } = deps;
  const readAll = (): Record<string, string> => JSON.parse(storage.read() ?? '{}') as Record<string, string>;
  const writeAll = (all: Record<string, string>) => storage.write(JSON.stringify(all));
  const owner = (): string => {
    const id = currentUserId();
    if (!id) throw new Error('Not signed in: cloud storage refuses every request.');
    return id;
  };
  const mine = (path: string) => path.startsWith(`${owner()}/`);

  return {
    async put(path, blob) {
      if (!mine(path)) throw new Error('Cloud storage refused the write: the path belongs to another account.');
      const all = readAll();
      all[path] = await blobToDataUrl(blob);
      writeAll(all);
    },
    async get(path) {
      if (!mine(path)) return null;
      const stored = readAll()[path];
      return stored ? dataUrlToBlob(stored).blob : null;
    },
    async list(prefix) {
      if (!mine(prefix)) return [];
      return Object.keys(readAll()).filter((path) => path.startsWith(prefix));
    },
    async remove(paths) {
      const all = readAll();
      for (const path of paths) if (mine(path)) delete all[path];
      writeAll(all);
    },
  };
}
