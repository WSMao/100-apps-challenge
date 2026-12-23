import type { SaveTarget } from '../ipc/pixels';
import type { Settings } from '../settings/settings';
import { fileName } from './fileName';

/** Where the settings say to save or share to, named apart from the `existing` files. */
export function saveTarget(
  { saveFolder: folder, filenamePattern, format }: Pick<Settings, 'saveFolder' | 'filenamePattern' | 'format'>,
  existing: readonly string[] = [],
): SaveTarget {
  return { folder, name: fileName(filenamePattern, new Date(), existing, format), format };
}
