import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';
import { ServiceError } from './errors.ts';

const run = promisify(execFile);

/** Opens a saved file in the app the person uses for it, or shows it in Finder. `opener` is macOS's `open`. */
export async function openFile(opener: string, filePath: string, inFolder: boolean): Promise<void> {
  if (!existsSync(filePath)) throw new ServiceError('file_missing');
  try {
    await run(opener, inFolder ? ['-R', filePath] : [filePath], { timeout: 20_000 });
  } catch (error) {
    console.error(error);
    throw new ServiceError('open_failed');
  }
}
