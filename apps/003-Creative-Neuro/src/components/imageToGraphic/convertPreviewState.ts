/**
 * The preview dialog's target, as observable state the dialog mounted in App shows (#305, spec #253).
 * Path: src/components/imageToGraphic/convertPreviewState.ts
 */
import { observableValue, useObservable } from '../../utils/observableValue.ts';

/** The id of the Image whose conversion is previewed, or null. */
const target = observableValue<string | null>(null);

export const openConvertPreview = (imageId: string): void => target.set(imageId);
export const closeConvertPreview = (): void => target.set(null);
export const useConvertPreviewTarget = (): string | null => useObservable(target);
