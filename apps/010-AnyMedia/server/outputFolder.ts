import { mkdir, mkdtemp, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { expandHome } from './config.ts';
import { ServiceError } from './errors.ts';

/** The folder the person asked for as a full path, created and proven writable. */
export async function usableFolder(input: unknown): Promise<string> {
  const typed = typeof input === 'string' ? expandHome(input.trim()) : '';
  // A relative path would depend on where the service was started from.
  if (!path.isAbsolute(typed)) throw new ServiceError('invalid_output_dir');
  const folder = path.resolve(typed);
  try {
    await mkdir(folder, { recursive: true });
    // Permission bits do not tell the whole story, so make something and take it away again.
    await rmdir(await mkdtemp(path.join(folder, '.anymedia-')));
  } catch {
    throw new ServiceError('invalid_output_dir');
  }
  return folder;
}
