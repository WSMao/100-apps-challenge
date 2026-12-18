/**
 * The async step before a chat batch with `convert_image_to_graphic` calls (spec #253, #311). UI-free.
 * Path: src/imageToGraphic/prepareConvertedImages.ts
 *
 * Like `prepareGeneratedImages` (#287) and `prepareEditedImages` (#290): recognizing a picture needs the network
 * and batches are synchronous, so each Image is recognized first (`runImageConversion`, which shows "converting"
 * on the Image) and the results go into the batch as `ExecuteOptions.preparedConversions`. Nothing here changes
 * the canvas. The job registry never keeps a result or a failure from here: the batch is what places the result, and
 * the AI hears about a failure in the chat (no preview to open, no failure message left on the Image).
 */
import { AiProxyError } from '../ai/aiProxyClient.ts';
import { NotADiagramError, UnreadableImageError, type ImageRecognizer, type RecognitionTarget } from '../ai/recognition/types.ts';
import type { CanvasToolStore } from '../canvasTools/index.ts';
import { convertImageTool } from '../canvasTools/tools/convertImage.ts';
import { requireUnlockedPageObject } from '../canvasTools/pageObjects.ts';
import type { CanvasToolCall, PreparedConversion } from '../canvasTools/types.ts';
import { MAX_IMAGES_PER_BATCH } from '../aiImages/prepareImageBatch.ts';
import { discardConversionJob } from './conversionJobs.ts';
import { runImageConversion, type ImagePicture } from './convertImage.ts';
import { ImageNotRasterizableError, type SvgRasterizer } from './prepareRecognitionImage.ts';

/** How many Images one batch may convert (each is a Gemini call). */
export const MAX_CONVERTED_IMAGES_PER_BATCH = MAX_IMAGES_PER_BATCH;

export interface PreparedConvertedImages {
  /** One per call, in call order (shorter than the calls when it stopped at a failure). */
  conversions: PreparedConversion[];
  /** True when the signal aborted before everything was converted. */
  cancelled: boolean;
}

export interface PrepareConvertedImagesArgs {
  calls: readonly CanvasToolCall[];
  store: CanvasToolStore;
  /** Missing: the calls get an error ("not available"). */
  recognizer: ImageRecognizer | undefined;
  signal?: AbortSignal;
  loadImage?: (assetId: string) => Promise<ImagePicture | null>;
  prepareImage?: (picture: ImagePicture) => Promise<ImagePicture>;
  rasterize?: SvgRasterizer;
  database?: Parameters<typeof runImageConversion>[0]['database'];
}

/** What the AI is told when a picture could not be converted (it relays this to the user). */
export function describeConversionFailure(error: unknown): string {
  if (error instanceof NotADiagramError) return 'the picture is not a flowchart or a mind map, so nothing was converted';
  if (error instanceof UnreadableImageError) return 'the picture could not be read well enough to convert; the user may try a clearer picture';
  if (error instanceof ImageNotRasterizableError) return 'the picture (an SVG) could not be read; nothing was converted';
  if (error instanceof AiProxyError) return `converting failed (${error.code}); the user may need to check the AI setup or try again later`;
  return 'converting the picture failed; try again later';
}

const TARGETS: readonly RecognitionTarget[] = ['diagram', 'mindmap', 'auto'];

/** The call's `{id, target}` (target defaults to `auto`), or the error the model hears when they are not valid. */
function parseConvertImageArgs(raw: unknown): { id: string; target: RecognitionTarget } | string {
  const args = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  if (typeof args.id !== 'string' || args.id === '') return 'convert_image_to_graphic needs "id", the id of an Image (a string)';
  const target = args.target ?? 'auto';
  if (typeof target !== 'string' || !TARGETS.includes(target as RecognitionTarget)) return `"target" must be one of ${TARGETS.join(', ')}`;
  return { id: args.id, target: target as RecognitionTarget };
}

/** Recognizes the Images the `convert_image_to_graphic` calls of a batch need. Never throws. */
export async function prepareConvertedImages({ calls, store, recognizer, signal, loadImage, prepareImage, rasterize, database }: PrepareConvertedImagesArgs): Promise<PreparedConvertedImages> {
  const conversions: PreparedConversion[] = [];
  const seen = new Set<string>();
  let made = 0;
  for (const call of calls) {
    if (call.name !== convertImageTool.definition.name) continue;
    if (signal?.aborted) return { conversions, cancelled: true };
    const fail = (error: string) => {
      conversions.push({ ok: false, error });
    };
    const parsed = parseConvertImageArgs(call.args);
    if (typeof parsed === 'string') return fail(parsed), { conversions, cancelled: false };
    const args = parsed;
    if (made >= MAX_CONVERTED_IMAGES_PER_BATCH) return fail(`at most ${MAX_CONVERTED_IMAGES_PER_BATCH} images can be converted in one reply; ask the user to continue`), { conversions, cancelled: false };
    if (!recognizer) return fail('converting images is not available'), { conversions, cancelled: false };
    if (seen.has(args.id)) return fail(`"${args.id}" is already converted by an earlier call of this reply; one conversion per Image`), { conversions, cancelled: false };
    seen.add(args.id);
    try {
      requireUnlockedPageObject(store.getState(), args.id, 'delete');
    } catch {
      break; // the tool itself reports why (unknown, locked)
    }
    made++;
    const outcome = await runImageConversion({
      store,
      imageId: args.id,
      target: args.target,
      recognizer,
      loadImage,
      prepareImage,
      rasterize,
      database,
    });
    if (outcome.status === 'converted') {
      // The batch places the result; nothing should wait on the Image for the user to confirm.
      discardConversionJob(args.id);
      conversions.push({ ok: true, kind: outcome.result.kind, document: outcome.result.document } as PreparedConversion);
      continue;
    }
    if (outcome.status === 'cancelled') return { conversions, cancelled: true };
    if (outcome.status === 'blocked') return fail(outcome.message), { conversions, cancelled: false };
    discardConversionJob(args.id);
    return fail(describeConversionFailure(outcome.error)), { conversions, cancelled: false };
  }
  return { conversions, cancelled: Boolean(signal?.aborted) };
}
