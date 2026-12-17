/**
 * Notices about saving that the app shows above the canvas (#127). Pure: the banner component
 * renders whatever this returns.
 */

import type { SaveProblem } from '../db/storageHealth.ts';
import { messages } from '../i18n/index.ts';

export interface StorageNotice {
  id: 'save-failed' | 'unavailable';
  text: string;
  /** Absent when saving as a file cannot help (a cloud project has no browser copy). */
  action?: 'save-as-file';
  /** Unavailable storage can be dismissed for this page (it comes back after a reload). */
  dismissible: boolean;
}

export function storageNotices({
  persistent,
  saveProblem,
  unavailableDismissed,
}: {
  persistent: boolean;
  saveProblem: SaveProblem | null;
  unavailableDismissed: boolean;
}): StorageNotice[] {
  const notices: StorageNotice[] = [];
  if (!persistent && !unavailableDismissed) {
    notices.push({
      id: 'unavailable',
      text: messages().files.unavailable,
      action: 'save-as-file',
      dismissible: true,
    });
  }
  if (saveProblem?.reason === 'cloud') {
    notices.push({ id: 'save-failed', text: messages().files.cloudSaveFailed, dismissible: false });
  } else if (persistent && saveProblem) {
    const why = saveProblem.reason === 'quota' ? messages().files.storageFull : messages().files.storageFailed;
    notices.push({
      id: 'save-failed',
      text: messages().files.saveFailed(why),
      action: 'save-as-file',
      dismissible: false,
    });
  }
  return notices;
}
