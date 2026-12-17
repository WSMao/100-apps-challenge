/**
 * The fake cloud database (#320) for unit tests, the E2E build and `pnpm dev` while no Supabase
 * project is configured. It keeps the rows in a small storage (the browser's localStorage, shared by
 * every tab and kept across reloads) and behaves like the real database for ownership: an account
 * only sees and changes its own rows; nobody signed in is refused.
 */
import type { CloudProjectRow, CloudProjectRows, CloudProjectSummaryRow } from './cloudRows.ts';

export interface CloudStorage {
  read(): string | null;
  write(value: string): void;
}

export function createMemoryCloudStorage(): CloudStorage {
  let value: string | null = null;
  return { read: () => value, write: (next) => void (value = next) };
}

export function createBrowserCloudStorage(key = 'creative-neuro:fake-cloud', target: Window = window): CloudStorage {
  return {
    read: () => target.localStorage.getItem(key),
    write: (value) => target.localStorage.setItem(key, value),
  };
}

type StoredRow = CloudProjectRow & { ownerId: string };

export function createFakeCloudRows(deps: {
  storage: CloudStorage;
  /** The signed-in account's id; null when signed out. */
  currentUserId: () => string | null;
}): CloudProjectRows {
  const { storage, currentUserId } = deps;
  const readAll = (): StoredRow[] => JSON.parse(storage.read() ?? '[]') as StoredRow[];
  const writeAll = (all: StoredRow[]) => storage.write(JSON.stringify(all));
  const owner = (): string => {
    const id = currentUserId();
    if (!id) throw new Error('Not signed in: the cloud refuses every request.');
    return id;
  };
  const strip = ({ ownerId: _ownerId, ...row }: StoredRow): CloudProjectRow => row;

  return {
    async get(id) {
      const me = owner();
      const row = readAll().find((r) => r.id === id && r.ownerId === me);
      return row ? strip(row) : null;
    },
    async list() {
      const me = owner();
      return readAll()
        .filter((r) => r.ownerId === me)
        .map(({ data: _data, version: _version, ownerId: _ownerId, ...summary }): CloudProjectSummaryRow => summary);
    },
    async insert(row) {
      const me = owner();
      const all = readAll();
      if (all.some((r) => r.id === row.id)) throw new Error('The cloud refused the insert: a project with this id already exists.');
      const stored: StoredRow = { ...row, ownerId: me, version: 1 };
      writeAll([...all, stored]);
      return stored.version;
    },
    async upsert(row) {
      const me = owner();
      const all = readAll();
      const existing = all.find((r) => r.id === row.id);
      if (existing && existing.ownerId !== me) {
        throw new Error('The cloud refused the write: the project belongs to another account.');
      }
      const stored: StoredRow = { ...row, ownerId: me, version: (existing?.version ?? 0) + 1 };
      writeAll(existing ? all.map((r) => (r.id === row.id ? stored : r)) : [...all, stored]);
      return stored.version;
    },
    async updateIfVersion(row, baseVersion) {
      const me = owner();
      const all = readAll();
      const existing = all.find((r) => r.id === row.id && r.ownerId === me);
      if (!existing || existing.version !== baseVersion) return null;
      const stored: StoredRow = { ...row, ownerId: me, version: existing.version + 1 };
      writeAll(all.map((r) => (r === existing ? stored : r)));
      return stored.version;
    },
    async remove(id) {
      const me = owner();
      writeAll(readAll().filter((r) => !(r.id === id && r.ownerId === me)));
    },
  };
}
