/**
 * Converting an Image in the background: picture -> recognizer -> converter -> job (spec #253, #305). UI-free.
 * Path: src/imageToGraphic/convertImage.ts
 *
 * `runImageConversion` never throws and never changes the canvas: it only reads the Image and records the
 * outcome in the job registry. Putting the result on the Page is `confirmImageConversion` (confirmConversion.ts).
 */
import { db, type CreativeNeuroDB } from '../db/index.ts';
import { isAbortError } from '../ai/isAbortError.ts';
import { NotADiagramError, type ImageRecognition, type ImageRecognizer, type RecognitionTarget } from '../ai/recognition/types.ts';
import type { CanvasToolStore } from '../canvasTools/index.ts';
import { loadImagePayload } from '../aiImages/editImage.ts';
import { isImageJobRunning } from '../aiImages/imageJobs.ts';
import { startConversionJob, type ConversionResult } from './conversionJobs.ts';
import { recognitionToDiagram } from './diagramFromRecognition.ts';
import { recognitionToMindMap } from './mindMapFromRecognition.ts';
import { prepareRecognitionImage, type SvgRasterizer } from './prepareRecognitionImage.ts';

/** Whether "convert to graphic" is offered: any Image that has a stored picture (same rule as editing it). */
export const canConvertImage = (node: { type?: string; data?: { assetId?: unknown } } | undefined): boolean =>
  node?.type === 'image' && typeof node.data?.assetId === 'string' && node.data.assetId.length > 0;

export type ImagePicture = { mimeType: string; base64: string };

export type ConversionOutcome =
  | { status: 'converted'; result: ConversionResult }
  | { status: 'failed'; error: unknown }
  | { status: 'cancelled' }
  | { status: 'blocked'; message: string };

export interface RunImageConversionArgs {
  store: CanvasToolStore;
  imageId: string;
  target: RecognitionTarget;
  recognizer: ImageRecognizer;
  /** Reads the Image's picture. Default: from the project's Assets. */
  loadImage?: (assetId: string) => Promise<ImagePicture | null>;
  /**
   * Turns the stored picture into one the recognizer accepts. Default (#309): SVG is drawn to a PNG, raster
   * pictures go through with the mime type their bytes show.
   * May throw; the conversion then fails and the canvas does not change.
   */
  prepareImage?: (picture: ImagePicture) => Promise<ImagePicture>;
  /** SVG to PNG for the default `prepareImage` (tests inject a fake; the browser's canvas is the default). */
  rasterize?: SvgRasterizer;
  database?: CreativeNeuroDB;
  isDark?: boolean;
}

/**
 * Turns a recognition into the result the user asked for. A chosen form is honored whatever `kind` the model reported;
 * `auto` follows the reported `kind` (a Diagram or a MindMap) and refuses `unknown`. Pure.
 */
export function convertRecognition(recognition: ImageRecognition, target: RecognitionTarget, options: { isDark?: boolean; idPrefix?: string }): ConversionResult {
  const kind = target === 'auto' ? recognition.kind : target;
  if (kind === 'mindmap') return { kind: 'mindmap', ...recognitionToMindMap(recognition, options) };
  if (kind === 'diagram') return { kind: 'diagram', ...recognitionToDiagram(recognition, options) };
  throw new NotADiagramError();
}

/** Starts the conversion of the Image `imageId`; resolves when it is converted, failed or cancelled. */
export async function runImageConversion(args: RunImageConversionArgs): Promise<ConversionOutcome> {
  const { store, imageId, target, recognizer, database = db } = args;
  const node = store.getState().nodes[imageId];
  if (!node || !canConvertImage(node)) return { status: 'blocked', message: `"${imageId}" has no picture to convert` };
  if (node.data.pendingImage || isImageJobRunning(imageId)) return { status: 'blocked', message: `"${imageId}" is busy with another AI job` };
  const job = startConversionJob(imageId, target);
  if (!job) return { status: 'blocked', message: `"${imageId}" is already converting or converted` };
  try {
    const assetId = node.data.assetId as string;
    const loaded = await (args.loadImage ?? ((id) => loadImagePayload(id, store.getState().project.id, database)))(assetId);
    if (!loaded) throw new Error(`The picture of "${imageId}" is not available`);
    const picture = await (args.prepareImage ?? ((p) => prepareRecognitionImage(p, { rasterize: args.rasterize })))(loaded);
    const recognition = await recognizer.recognize({ image: picture, target }, { signal: job.signal });
    if (job.signal.aborted) return { status: 'cancelled' };
    const result = convertRecognition(recognition, target, {
      isDark: args.isDark ?? store.getState().themeMode === 'dark',
      idPrefix: `img${Date.now().toString(36)}`,
    });
    job.succeed(result);
    return { status: 'converted', result };
  } catch (error) {
    if (job.signal.aborted || isAbortError(error)) return { status: 'cancelled' };
    job.fail(error);
    return { status: 'failed', error };
  }
}
