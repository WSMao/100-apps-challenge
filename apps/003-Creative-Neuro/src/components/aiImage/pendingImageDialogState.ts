/**
 * The two small questions of the pending new image (spec #252, #288), as observable state the dialogs in App show:
 * - the side-by-side compare dialog for one Image (`openCompareImagesDialog`), and
 * - the "a new image is pending, regenerate?" confirm (`askReplacePendingImage`), a promise like `askLeaveChoice`.
 * Path: src/components/aiImage/pendingImageDialogState.ts
 */
import { observableValue, useObservable } from '../../utils/observableValue.ts';
import type { ImageScope } from '../../aiImages/pendingImage.ts';

export interface CompareImagesTarget {
  scope: ImageScope;
  nodeId: string;
}

const compareTarget = observableValue<CompareImagesTarget | null>(null);

/** Opens the compare dialog for the Image `nodeId` (it must have a pending new image). */
export function openCompareImagesDialog(target: CompareImagesTarget): void {
  compareTarget.set({ ...target });
}

export function closeCompareImagesDialog(): void {
  compareTarget.set(null);
}

export const useCompareImagesTarget = (): CompareImagesTarget | null => useObservable(compareTarget);

export interface ReplacePendingQuestion {
  answer: (replace: boolean) => void;
}

const replaceQuestion = observableValue<ReplacePendingQuestion | null>(null);

/** Asks "a new image is pending, regenerate?"; true when the user confirms. Asking again answers the previous one "no". */
export function askReplacePendingImage(): Promise<boolean> {
  replaceQuestion.get()?.answer(false);
  return new Promise((resolve) => {
    replaceQuestion.set({
      answer: (replace) => {
        replaceQuestion.set(null);
        resolve(replace);
      },
    });
  });
}

export const useReplacePendingQuestion = (): ReplacePendingQuestion | null => useObservable(replaceQuestion);
