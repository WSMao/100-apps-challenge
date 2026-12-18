/**
 * The Home folder (#140): chosen once, remembered in IndexedDB (the directory handle itself), its
 * top-level `.neuro.json` files listed fresh from disk each time. ⌘S starts its save picker there.
 * Hidden in browsers without the File System Access API.
 */

import type { CreativeNeuroDB } from '../db/index.ts';
import type { FileHandleLike } from './projectFiles.ts';
import { lazySingleton } from './lazySingleton.ts';

export interface DirectoryHandleLike {
  readonly name: string;
  values(): AsyncIterable<{ kind: string; name: string }>;
  /** The path of a file inside this folder, or null when it is elsewhere. */
  resolve?(handle: unknown): Promise<string[] | null>;
  queryPermission?(descriptor: { mode: 'readwrite' }): Promise<PermissionState | string>;
  requestPermission?(descriptor: { mode: 'readwrite' }): Promise<PermissionState | string>;
}

export interface HomeFolderEnv {
  showDirectoryPicker?: (options?: { mode?: 'readwrite' }) => Promise<DirectoryHandleLike>;
}

export type HomeStatus =
  | { kind: 'unset' }
  | { kind: 'needs-reconnect'; folderName: string }
  | { kind: 'ready'; folderName: string };

export interface HomeFile {
  name: string;
  lastModified: number;
  handle: FileHandleLike;
}

export interface HomeFolder {
  readonly supported: boolean;
  /** Asks for a folder (must run from a user gesture). Resolves to whether one was chosen. */
  choose(): Promise<boolean>;
  /** Re-grants access after a browser restart (must run from a user gesture). */
  reconnect(): Promise<boolean>;
  clear(): Promise<void>;
  getStatus(): Promise<HomeStatus>;
  /** Top-level `.neuro.json` files, by name; empty unless the folder is ready. */
  listFiles(): Promise<HomeFile[]>;
  /** The folder for a picker's `startIn`, when it is set and usable. */
  getHandleForPicker(): Promise<DirectoryHandleLike | undefined>;
}

const HOME_KEY = 'homeFolder';
const READWRITE = { mode: 'readwrite' as const };
const isProjectFile = (name: string) => name.toLowerCase().endsWith('.neuro.json');

export function createHomeFolder(database: CreativeNeuroDB, env: HomeFolderEnv): HomeFolder {
  const stored = async () => (await database.settings.get(HOME_KEY))?.value as DirectoryHandleLike | undefined;
  const granted = async (handle: DirectoryHandleLike) =>
    ((await handle.queryPermission?.(READWRITE)) ?? 'granted') === 'granted';

  return {
    supported: typeof env.showDirectoryPicker === 'function',

    async choose() {
      if (!env.showDirectoryPicker) return false;
      try {
        const handle = await env.showDirectoryPicker(READWRITE);
        await database.settings.put({ key: HOME_KEY, value: handle });
        return true;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return false;
        throw error;
      }
    },

    async reconnect() {
      const handle = await stored();
      if (!handle) return false;
      return ((await handle.requestPermission?.(READWRITE)) ?? 'granted') === 'granted';
    },

    async clear() {
      await database.settings.delete(HOME_KEY);
    },

    async getStatus() {
      const handle = await stored();
      if (!handle) return { kind: 'unset' };
      return (await granted(handle))
        ? { kind: 'ready', folderName: handle.name }
        : { kind: 'needs-reconnect', folderName: handle.name };
    },

    async listFiles() {
      const handle = await stored();
      if (!handle || !(await granted(handle))) return [];
      const files: HomeFile[] = [];
      for await (const entry of handle.values()) {
        if (entry.kind !== 'file' || !isProjectFile(entry.name)) continue;
        const fileHandle = entry as unknown as FileHandleLike;
        try {
          const file = await fileHandle.getFile();
          files.push({ name: entry.name, lastModified: file.lastModified, handle: fileHandle });
        } catch {
          // Unreadable (moved mid-listing, locked by another app): leave it out, keep the rest (#168).
        }
      }
      return files.sort((a, b) => a.name.localeCompare(b.name));
    },

    async getHandleForPicker() {
      const handle = await stored();
      return handle && (await granted(handle)) ? handle : undefined;
    },
  };
}

// ---------------------------------------------------------------------------
// Browser wiring
// ---------------------------------------------------------------------------

const browserHome = lazySingleton(async (): Promise<HomeFolder> => {
  const { db } = await import('../db/index.ts');
  const host = window as unknown as { showDirectoryPicker?: HomeFolderEnv['showDirectoryPicker'] };
  return createHomeFolder(db, {
    showDirectoryPicker: host.showDirectoryPicker
      ? (options) => host.showDirectoryPicker!(options) // resolved at call time
      : undefined,
  });
});

export const getHomeFolder = (): Promise<HomeFolder> => browserHome.get();
