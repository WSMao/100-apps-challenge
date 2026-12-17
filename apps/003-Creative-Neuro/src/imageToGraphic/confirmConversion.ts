/**
 * Confirming a converted Image: the result replaces the Image (spec #253, #305). UI-free.
 * Path: src/imageToGraphic/confirmConversion.ts
 *
 * ONE canvas-tool batch (`convert_image_to_graphic`): the Image is deleted and the Diagram is placed centered on
 * it, so it is one Undo step; a locked Image (or a locked Frame around it) refuses and nothing changes.
 * The preview dialog (#305), its editable version (#310) and the chat (#311) all confirm through here.
 */
import { executeCanvasToolCalls, type CanvasToolStore, type PreparedConversionNodeData } from '../canvasTools/index.ts';
import { discardConversionJob, type ConversionResult } from './conversionJobs.ts';

export type ConfirmConversionOutcome =
  | { ok: true; /** Id of the new Diagram or MindMap. */ diagramId: string; kind: ConversionResult['kind']; deletedImageId: string }
  | { ok: false; message: string; locked: boolean };

/** Replaces the Image `imageId` by `result` on the current Page (`nodeData`: title / label for the new object, set in the same step). On success the Image's conversion job is cleared. */
export function confirmImageConversion(store: CanvasToolStore, imageId: string, result: ConversionResult, nodeData?: PreparedConversionNodeData): ConfirmConversionOutcome {
  const batch = executeCanvasToolCalls(
    store,
    [{ name: 'convert_image_to_graphic', args: { id: imageId } }],
    { preparedConversions: [result.kind === 'mindmap' ? { ok: true, kind: 'mindmap', document: result.document, nodeData } : { ok: true, kind: 'diagram', document: result.document, nodeData }] }
  );
  const first = batch.results[0];
  if (!batch.ok || first?.status !== 'ok') {
    const failed = batch.results.find((r) => r.status === 'error');
    return { ok: false, message: failed?.status === 'error' ? failed.error : 'The conversion could not be placed', locked: failed?.status === 'error' && Boolean(failed.locked) };
  }
  discardConversionJob(imageId);
  return { ok: true, diagramId: String(first.result.id), kind: result.kind, deletedImageId: imageId };
}
