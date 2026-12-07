/**
 * Creative-Neuro System Clipboard access for Node Copy / Paste (#99)
 * Path: src/components/workspace/systemClipboard.ts
 *
 * The only module that touches `navigator.clipboard`. Besides the port it owns the single piece of copy state:
 * the last payload this App wrote. That in-App copy is read ONLY when the system clipboard read itself is
 * refused (permission denied); a readable clipboard (even an empty or foreign one) always wins.
 */

export interface ClipboardPort {
  readText(): Promise<string>;
  writeText(text: string): Promise<void>;
}

const browserClipboard: ClipboardPort = {
  readText: () =>
    typeof navigator !== 'undefined' && navigator.clipboard?.readText
      ? navigator.clipboard.readText()
      : Promise.reject(new Error('Clipboard read unavailable')),
  writeText: (text) =>
    typeof navigator !== 'undefined' && navigator.clipboard?.writeText
      ? navigator.clipboard.writeText(text)
      : Promise.reject(new Error('Clipboard write unavailable')),
};

let activePort: ClipboardPort = browserClipboard;

/** Test seam: the one external boundary (also forgets the in-App copy). Pass nothing to restore `navigator.clipboard`. */
export function setClipboardPortForTests(port?: ClipboardPort): void {
  activePort = port ?? browserClipboard;
  lastCopiedInApp = null;
}

let lastCopiedInApp: string | null = null;

/**
 * Writes `text` to the system clipboard. Resolves `true` when the system clipboard accepted it.
 * `rememberInApp` keeps the text for in-App paste even if the system write fails (Copy); Cut passes `false`
 * so a failed write leaves no stale copy behind.
 */
export async function writeClipboardText(
  text: string,
  options: { rememberInApp: boolean }
): Promise<boolean> {
  try {
    await activePort.writeText(text);
    lastCopiedInApp = text;
    return true;
  } catch {
    if (options.rememberInApp) lastCopiedInApp = text;
    return false;
  }
}

/** System clipboard text; the in-App copy only when the read is refused. */
export async function readClipboardText(): Promise<string | null> {
  try {
    return await activePort.readText();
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
