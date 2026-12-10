/**
 * Notices about saving that the app shows above the canvas (#127). Pure: the banner component
 * renders whatever this returns.
 */

import type { SaveProblem } from '../db/storageHealth.ts';

export interface StorageNotice {
  id: 'save-failed' | 'unavailable';
  text: string;
  action: 'save-as-file';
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
      text: 'This browser cannot keep projects; they disappear when closed. Save as a file with ⌘S.',
      action: 'save-as-file',
      dismissible: true,
    });
  }
  if (persistent && saveProblem) {
    const why = saveProblem.reason === 'quota' ? 'browser storage is full' : 'writing to browser storage failed';
    notices.push({
      id: 'save-failed',
      text: `Cannot save in the browser (${why}). Press ⌘S to save as a file so nothing is lost.`,
      action: 'save-as-file',
      dismissible: false,
    });
  }
  return notices;
}
