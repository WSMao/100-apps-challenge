/**
 * Which Images are being converted to a Diagram / MindMap in the background (spec #253, #305). UI-free.
 * Path: src/imageToGraphic/conversionJobs.ts
 *
 * Kept outside the project store on purpose: progress and the converted result are not project data, so they
 * never reach Undo, autosave or export. Keyed by the Image's node id (Page Images only). It is separate from
 * `src/aiImages/imageJobs.ts` (regenerate / edit), whose states cannot carry a result.
 *
 *   converting --succeed(result)--> converted --discard / confirm--> (none)
 *        |  \--fail(error)--> failed --dismiss / start again--> (none / converting)
 *        \--cancel--> (none)
 *
 * #308 adds the failure UI, retry, cancel-on-delete and parallel limits on top of this API.
 */
import { observableValue, useObservable } from '../utils/observableValue.ts';
import type { DiagramDocument, MindMapDocument } from '../types/index.ts';
import type { RecognitionTarget } from '../ai/recognition/types.ts';

/** What a finished conversion holds: a Diagram (#305) or a MindMap (#307). */
export interface ConvertedDiagram {
  kind: 'diagram';
  document: DiagramDocument;
  /** What could not be converted (developer words). */
  skipped: string[];
}
export interface ConvertedMindMap {
  kind: 'mindmap';
  document: MindMapDocument;
  /** What could not be converted as drawn (developer words). */
  skipped: string[];
}
export type ConversionResult = ConvertedDiagram | ConvertedMindMap;

export type ConversionJobState =
  | { status: 'converting'; target: RecognitionTarget }
  | { status: 'converted'; target: RecognitionTarget; result: ConversionResult }
  | { status: 'failed'; target: RecognitionTarget; error: unknown };

interface JobEntry {
  state: ConversionJobState;
  controller: AbortController;
}

const jobs = observableValue<ReadonlyMap<string, JobEntry>>(new Map());

function put(imageId: string, entry: JobEntry | null): void {
  const next = new Map(jobs.get());
  if (entry) next.set(imageId, entry);
  else next.delete(imageId);
  jobs.set(next);
}

export interface ConversionJob {
  signal: AbortSignal;
  /** The conversion finished: the Image shows "converted". Ignored when the job was cancelled meanwhile. */
  succeed: (result: ConversionResult) => void;
  /** The conversion failed: the Image shows `error` until dismissed. Ignored when the job was cancelled meanwhile. */
  fail: (error: unknown) => void;
  /** Ends the job without a result (the work was cancelled by someone else). */
  finish: () => void;
}

export const getConversionJob = (imageId: string): ConversionJobState | undefined => jobs.get().get(imageId)?.state;

/** The Images that have a job (any state). */
export const conversionJobImageIds = (): string[] => [...jobs.get().keys()];

export const isConversionRunning = (imageId: string): boolean => getConversionJob(imageId)?.status === 'converting';

/** Starts converting the Image, or returns null when it is already converting or already holds a converted result. A failed one is replaced. */
export function startConversionJob(imageId: string, target: RecognitionTarget): ConversionJob | null {
  const current = getConversionJob(imageId);
  if (current && current.status !== 'failed') return null;
  const controller = new AbortController();
  put(imageId, { state: { status: 'converting', target }, controller });
  const mine = () => jobs.get().get(imageId)?.controller === controller;
  return {
    signal: controller.signal,
    succeed: (result) => mine() && put(imageId, { state: { status: 'converted', target, result }, controller }),
    fail: (error) => mine() && put(imageId, { state: { status: 'failed', target, error }, controller }),
    finish: () => mine() && put(imageId, null),
  };
}

/** Cancels a running conversion (its recognizer call is aborted; nothing is changed). */
export function cancelConversionJob(imageId: string): void {
  const entry = jobs.get().get(imageId);
  if (entry?.state.status !== 'converting') return;
  entry.controller.abort();
  put(imageId, null);
}

/** Drops a converted result or a failed message: the Image is idle again. A running job is cancelled. */
export function discardConversionJob(imageId: string): void {
  const entry = jobs.get().get(imageId);
  if (!entry) return;
  if (entry.state.status === 'converting') entry.controller.abort();
  put(imageId, null);
}

/** React: the conversion state of the Image. */
export function useConversionJob(imageId: string): ConversionJobState | undefined {
  return useObservable(jobs).get(imageId)?.state;
}
