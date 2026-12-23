/**
 * The annotation document: one per image. Pure logic, no DOM and no Tauri. This is the
 * shell that editing commands, undo/redo and compositing are added to.
 */
import type { PixelImage } from '../ipc/pixels';

export type Annotation = never;

export interface AnnotationDocument {
  readonly base: PixelImage;
  readonly annotations: readonly Annotation[];
}

export function createDocument(base: PixelImage): AnnotationDocument {
  return { base, annotations: [] };
}
