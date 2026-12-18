/**
 * Which Image the "edit with AI" dialog is open for, if any (#289). Entry points (Floating Action Bar, context
 * menu) call `openEditImageDialog`; the one dialog mounted in App shows it.
 * Path: src/components/aiImage/editImageDialogState.ts
 */
import { observableValue, useObservable } from '../../utils/observableValue.ts';
import type { ImageScope } from '../../aiImages/pendingImage.ts';

export interface EditImageTarget {
  scope: ImageScope;
  nodeId: string;
}

const openTarget = observableValue<EditImageTarget | null>(null);

export function openEditImageDialog(target: EditImageTarget): void {
  openTarget.set({ ...target });
}

export function closeEditImageDialog(): void {
  openTarget.set(null);
}

export const useEditImageTarget = (): EditImageTarget | null => useObservable(openTarget);
