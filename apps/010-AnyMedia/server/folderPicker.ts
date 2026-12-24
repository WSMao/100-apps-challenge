import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ServiceError } from './errors.ts';

const run = promisify(execFile);

// The folder shown first comes as an argument, so nothing in its name is read as script.
const script = `on run argv
  tell me to activate
  try
    set shown to (POSIX file (item 1 of argv)) as alias
  on error
    set shown to path to downloads folder
  end try
  try
    return POSIX path of (choose folder with prompt "選擇影片的儲存位置" default location shown)
  on error number -128
    return ""
  end try
end run`;

/** Asks for a folder in the Mac's own window. Null when the person closes it. */
export function createFolderPicker(pickerPath: string) {
  let open: Promise<string | null> | null = null;

  async function ask(current: string): Promise<string | null> {
    try {
      const { stdout } = await run(pickerPath, ['-e', script, current], { timeout: 10 * 60_000 });
      return stdout.replace(/\n$/, '') || null;
    } catch (error) {
      console.error(error);
      throw new ServiceError('picker_failed');
    }
  }

  /** Asked again while the window is open, it waits for the same answer. */
  return (current: string): Promise<string | null> => (open ??= ask(current).finally(() => (open = null)));
}
