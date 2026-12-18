/**
 * Creative-Neuro System Clipboard access for Node Copy / Paste (#99)
 * Path: src/components/workspace/systemClipboard.ts
 *
 * The only module that touches `navigator.clipboard`. One copy writes several formats (readable text/plain, the
 * payload in a custom format, and text/html carrying it for browsers without custom formats); one read returns
 * whichever of them are there. Besides the port it owns the single piece of copy state: the last bundle this App
 * wrote. That in-App copy is read ONLY when the system clipboard read itself is refused (permission denied); a
 * readable clipboard (even an empty or foreign one) always wins.
 */

import { NODE_CLIPBOARD_CUSTOM_MIME, type ClipboardBundle } from '../../utils/nodeClipboard.ts';

export type { ClipboardBundle };

export interface ClipboardPort {
  read(): Promise<Partial<ClipboardBundle>>;
  write(bundle: ClipboardBundle): Promise<void>;
}

const blob = (data: string, type: string) => new Blob([data], { type });

/** Reads every format this App knows from the first clipboard item; plain `readText` when `read()` is unavailable. */
async function readBrowserClipboard(): Promise<Partial<ClipboardBundle>> {
  const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  if (!clipboard) throw new Error('Clipboard read unavailable');
  if (!clipboard.read) return { text: await clipboard.readText() };
  let items: ClipboardItems;
  try {
    items = await clipboard.read();
  } catch {
    return { text: await clipboard.readText() };
  }
  const out: Partial<ClipboardBundle> = { text: '' };
  for (const item of items) {
    const has = (type: string) => item.types.includes(type);
    if (has(NODE_CLIPBOARD_CUSTOM_MIME)) out.custom = await (await item.getType(NODE_CLIPBOARD_CUSTOM_MIME)).text();
    if (has('text/html')) out.html = await (await item.getType('text/html')).text();
    const imageType = item.types.find((t) => t.startsWith('image/'));
    if (imageType && !out.image) out.image = await item.getType(imageType);
    if (has('text/plain')) out.text = await (await item.getType('text/plain')).text();
  }
  return out;
}

async function writeBrowserClipboard(bundle: ClipboardBundle): Promise<void> {
  const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  if (!clipboard) throw new Error('Clipboard write unavailable');
  if (!clipboard.write || typeof ClipboardItem === 'undefined') return clipboard.writeText(bundle.text);
  const customOk = Boolean(bundle.custom) && ClipboardItem.supports?.(NODE_CLIPBOARD_CUSTOM_MIME) === true;
  const parts: Record<string, Blob> = { 'text/plain': blob(bundle.text, 'text/plain') };
  if (customOk) parts[NODE_CLIPBOARD_CUSTOM_MIME] = blob(bundle.custom!, NODE_CLIPBOARD_CUSTOM_MIME);
  // Without a custom format the payload rides in text/html, which every browser keeps
  else if (bundle.html) parts['text/html'] = blob(bundle.html, 'text/html');
  // The copied image itself, for pasting into other apps (#176)
  if (bundle.image) parts['image/png'] = bundle.image;
  await clipboard.write([new ClipboardItem(parts)]);
}

const browserClipboard: ClipboardPort = { read: readBrowserClipboard, write: writeBrowserClipboard };

let activePort: ClipboardPort = browserClipboard;

/** Test seam: the one external boundary (also forgets the in-App copy). Pass nothing to restore `navigator.clipboard`. */
export function setClipboardPortForTests(port?: ClipboardPort): void {
  activePort = port ?? browserClipboard;
  lastCopiedInApp = null;
}

let lastCopiedInApp: ClipboardBundle | null = null;

/**
 * Writes `bundle` to the system clipboard. Resolves `true` when the system clipboard accepted it.
 * `rememberInApp` keeps the bundle for in-App paste even if the system write fails (Copy); Cut passes `false`
 * so a failed write leaves no stale copy behind.
 */
export async function writeClipboardBundle(
  bundle: ClipboardBundle,
  options: { rememberInApp: boolean }
): Promise<boolean> {
  try {
    await activePort.write(bundle);
    lastCopiedInApp = bundle;
    return true;
  } catch {
    if (options.rememberInApp) lastCopiedInApp = bundle;
    return false;
  }
}

/** System clipboard formats; the in-App copy only when the read is refused. */
export async function readClipboardBundle(): Promise<Partial<ClipboardBundle> | null> {
  try {
    return await activePort.read();
  } catch {
    return lastCopiedInApp;
  }
}

let inFlightOperation: Promise<unknown> = Promise.resolve();

/** Records the latest asynchronous clipboard operation so callers that need to wait for it can. */
export function trackClipboardOperation<T>(operation: Promise<T>): Promise<T> {
  inFlightOperation = operation;
  return operation;
}

/** Test seam: resolves when the most recent clipboard operation has settled. */
export function whenClipboardIdle(): Promise<void> {
  return inFlightOperation.then(
    () => undefined,
    () => undefined
  );
}
