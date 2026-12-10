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
      text: '這個瀏覽器無法保存專案，關閉後會消失。請用 ⌘S 存成檔案。',
      action: 'save-as-file',
      dismissible: true,
    });
  }
  if (persistent && saveProblem) {
    const why = saveProblem.reason === 'quota' ? '瀏覽器儲存空間已滿' : '寫入瀏覽器儲存空間時發生錯誤';
    notices.push({
      id: 'save-failed',
      text: `無法儲存到瀏覽器（${why}）。請按 ⌘S 存成檔案，以免遺失。`,
      action: 'save-as-file',
      dismissible: false,
    });
  }
  return notices;
}
