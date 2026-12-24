import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { HistoryItem, Settings } from '../shared/api.ts';
import { isFileNameStyle } from '../shared/fileName.ts';
import { isCutMode } from '../shared/clip.ts';
import { isLeap } from '../shared/leap.ts';
import { isDefaultHeight } from '../shared/quality.ts';
import { isTitleLanguage } from '../shared/titleLanguage.ts';
import { ServiceError } from './errors.ts';

function storageFailed(error: unknown): ServiceError {
  console.error(error);
  return new ServiceError('storage_failed');
}

/** One JSON file in the data folder, or a value held in memory when there is no folder. */
function jsonFile<T>(dataDir: string | undefined, name: string, fallback: T, isValid: (value: unknown) => boolean) {
  let held = fallback;
  let lastChange: Promise<unknown> = Promise.resolve();

  async function read(): Promise<T> {
    if (dataDir === undefined) return held;
    const file = path.join(dataDir, name);
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT' || code === 'ENOTDIR') return fallback;
      throw storageFailed(error);
    }
    try {
      const value: unknown = JSON.parse(text);
      if (isValid(value)) return value as T;
    } catch {
      // Not JSON: handled like any other damage.
    }
    // Set it aside rather than write over it, so nothing the person had is destroyed.
    await rename(file, `${file}.damaged-${Date.now()}`).catch(() => {});
    return fallback;
  }

  async function write(value: T): Promise<void> {
    if (dataDir === undefined) return void (held = value);
    const file = path.join(dataDir, name);
    try {
      await mkdir(dataDir, { recursive: true });
      // Renaming over the old file means a crash cannot leave half a file behind.
      await writeFile(`${file}.tmp`, JSON.stringify(value, null, 2));
      await rename(`${file}.tmp`, file);
    } catch (error) {
      throw storageFailed(error);
    }
  }

  return {
    read,
    /** Changes run one after another, so none of them overwrites another's work. */
    update(change: (current: T) => T): Promise<T> {
      const next = lastChange.then(async () => {
        const value = change(await read());
        await write(value);
        return value;
      });
      lastChange = next.catch(() => {});
      return next;
    },
  };
}

const hasText = (value: unknown, ...keys: string[]) =>
  typeof value === 'object' && value !== null && keys.every((key) => typeof (value as Record<string, unknown>)[key] === 'string');

const isSettings = (value: unknown) => hasText(value, 'outputDir') && path.isAbsolute((value as Settings).outputDir);

const isHistory = (value: unknown) =>
  Array.isArray(value) && value.every((item) => hasText(item, 'id', 'title', 'url', 'filePath', 'savedAt'));

/** What the app remembers: the settings the person chose and what was downloaded. */
export function createStore(dataDir: string | undefined, defaults: Settings) {
  const settings = jsonFile<Settings>(dataDir, 'settings.json', defaults, isSettings);
  /** A file from before a setting existed, or with a value no longer accepted, gets the default for it. */
  const complete = (saved: Settings): Settings => {
    const fileName = { ...defaults.fileName, ...saved.fileName };
    return {
      outputDir: saved.outputDir,
      titleLanguage: isTitleLanguage(saved.titleLanguage) ? saved.titleLanguage : defaults.titleLanguage,
      fileName: isFileNameStyle(fileName) ? fileName : defaults.fileName,
      nextNumber: Number.isSafeInteger(saved.nextNumber) && saved.nextNumber > 0 ? saved.nextNumber : defaults.nextNumber,
      defaultHeight: isDefaultHeight(saved.defaultHeight) ? saved.defaultHeight : defaults.defaultHeight,
      cutMode: isCutMode(saved.cutMode) ? saved.cutMode : defaults.cutMode,
      leap: isLeap(saved.leap) ? saved.leap : defaults.leap,
    };
  };
  const history = jsonFile<HistoryItem[]>(dataDir, 'history.json', [], isHistory);
  return {
    history: history.read,
    async addItem(saved: Pick<HistoryItem, 'title' | 'url' | 'filePath'>): Promise<void> {
      const item = { id: randomUUID(), ...saved, savedAt: new Date().toISOString() };
      await history.update((items) => [item, ...items]);
    },
    /** Forgets what matches. The files stay. */
    forget: async (matches: (item: HistoryItem) => boolean): Promise<void> =>
      void (await history.update((items) => items.filter((item) => !matches(item)))),
    settings: async () => complete(await settings.read()),
    /** Changes what is given and keeps the rest. */
    saveSettings: (changes: Partial<Settings>) =>
      settings.update((saved) => {
        const before = complete(saved);
        // Turned on, the numbers begin again.
        const restarts = changes.fileName?.number && !before.fileName.number;
        return { ...before, ...changes, ...(restarts && { nextNumber: 1 }) };
      }),
    /** The number has been given to a file. Not counted when the numbers were begun again meanwhile. */
    useNumber: (number: number) =>
      settings.update((saved) => {
        const before = complete(saved);
        return before.nextNumber === number ? { ...before, nextNumber: number + 1 } : before;
      }),
  };
}

export type Store = ReturnType<typeof createStore>;
