/**
 * Which generate-image dialog is open, if any (#292). Any entry point opens the one dialog mounted in App:
 * the toolbar (#292), the empty-canvas right-click menu with a Page position (#286), …
 * Path: src/components/aiImage/generateImageDialogState.ts
 */
import type { ImageScope } from '../../aiImages/pendingImage.ts';
import { observableValue, useObservable } from '../../utils/observableValue.ts';

/** What the dialog generates for. */
export interface GenerateImageTarget {
  /** Put the Image's top-left corner here (Page coordinates) instead of a free spot in view (#286). */
  position?: { x: number; y: number };
  /** Put the generated picture into this Image inside a Diagram or MindMap instead of adding an Image (#291). */
  image?: { scope: ImageScope; nodeId: string };
}

const openTarget = observableValue<GenerateImageTarget | null>(null);

/** Opens the generate dialog (replacing the target of one already open). */
export function openGenerateImageDialog(target: GenerateImageTarget = {}): void {
  openTarget.set({ ...target });
}

export function closeGenerateImageDialog(): void {
  openTarget.set(null);
}

/** The open dialog's target; null while it is closed. */
export const useGenerateImageTarget = (): GenerateImageTarget | null => useObservable(openTarget);
