/**
 * Creative-Neuro Diagram Mermaid file access (File System Access API)
 * Path: src/components/diagram/mermaidFileAccess.ts
 *
 * Lets Mermaid `Save` write back to the file that was opened (or last saved as) instead of downloading
 * a copy. Handles live only in memory for the session (a reload asks the user to Open again); browsers
 * without the API report `unsupported` and the panel falls back to <input type=file> + download.
 */

interface WritableLike {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
}

export interface MermaidFileHandleLike {
  name: string;
  getFile: () => Promise<{ name: string; text: () => Promise<string> }>;
  createWritable: () => Promise<WritableLike>;
  queryPermission?: (opts: { mode: 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts: { mode: 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

export interface MermaidFileHost {
  showOpenFilePicker?: (opts?: unknown) => Promise<MermaidFileHandleLike[]>;
  showSaveFilePicker?: (opts?: unknown) => Promise<MermaidFileHandleLike>;
}

const PICKER_TYPES = [
  {
    description: 'Mermaid',
    accept: { 'text/plain': ['.mmd', '.md', '.txt'] },
  },
];

const handles = new Map<string, MermaidFileHandleLike>();

function defaultHost(): MermaidFileHost {
  return (typeof window !== 'undefined' ? (window as unknown as MermaidFileHost) : {}) as MermaidFileHost;
}

const isAbort = (err: unknown) => (err as { name?: string } | null)?.name === 'AbortError';

export function hasMermaidFileHandle(key: string): boolean {
  return handles.has(key);
}

export function forgetMermaidFileHandle(key: string): void {
  handles.delete(key);
}

export type OpenResult =
  | { status: 'opened'; name: string; text: string }
  | { status: 'cancelled' }
  | { status: 'unsupported' };

export async function openMermaidFileWithHandle(
  key: string,
  host: MermaidFileHost = defaultHost()
): Promise<OpenResult> {
  if (typeof host.showOpenFilePicker !== 'function') return { status: 'unsupported' };
  try {
    const [handle] = await host.showOpenFilePicker({ types: PICKER_TYPES, multiple: false });
    if (!handle) return { status: 'cancelled' };
    const file = await handle.getFile();
    const text = await file.text();
    handles.set(key, handle);
    return { status: 'opened', name: file.name, text };
  } catch (err) {
    if (isAbort(err)) return { status: 'cancelled' };
    throw err;
  }
}

async function writeTo(handle: MermaidFileHandleLike, text: string): Promise<void> {
  const w = await handle.createWritable();
  await w.write(text);
  await w.close();
}

export type SaveResult =
  | { status: 'saved'; name: string }
  | { status: 'no-handle' }
  | { status: 'denied' };

export async function saveMermaidToLinkedFile(key: string, text: string): Promise<SaveResult> {
  const handle = handles.get(key);
  if (!handle) return { status: 'no-handle' };
  let perm = (await handle.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
  if (perm !== 'granted') perm = (await handle.requestPermission?.({ mode: 'readwrite' })) ?? 'denied';
  if (perm !== 'granted') return { status: 'denied' };
  await writeTo(handle, text);
  return { status: 'saved', name: handle.name };
}

export type SaveAsResult =
  | { status: 'saved'; name: string }
  | { status: 'cancelled' }
  | { status: 'unsupported' };

export async function saveMermaidAsWithHandle(
  key: string,
  suggestedName: string,
  text: string,
  host: MermaidFileHost = defaultHost()
): Promise<SaveAsResult> {
  if (typeof host.showSaveFilePicker !== 'function') return { status: 'unsupported' };
  try {
    const handle = await host.showSaveFilePicker({ suggestedName, types: PICKER_TYPES });
    await writeTo(handle, text);
    handles.set(key, handle);
    return { status: 'saved', name: handle.name };
  } catch (err) {
    if (isAbort(err)) return { status: 'cancelled' };
    throw err;
  }
}
