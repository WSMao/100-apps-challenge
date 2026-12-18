/**
 * AI chat - one response (spec #249)
 * Path: src/ai/chat/runChatResponse.ts
 *
 * Send one message and run the response: read the canvas (selection included) → call the model →
 * run its tool calls through the canvas tools (one batch = one Undo step) → hand the results back
 * → repeat until the model answers with text only, or the step limit is reached.
 *
 * The canvas is read again before every model call, so edits the user makes between steps are
 * seen. Tool batches run synchronously, so they never interleave with the user's own edits; the
 * "editing" status is reported, and the browser gets a frame to paint it, before each batch runs.
 * Progress is reported through `onEvent`; the returned promise never rejects.
 */
import {
  canvasToolDefinitions,
  executeCanvasToolCalls,
  readCanvas,
  type CanvasToolBatchResult,
  type CanvasToolCallResult,
  type CanvasToolDefinition,
  type CanvasToolStore,
  type ImageAssetLookup,
  type VisibleArea,
} from '../../canvasTools/index.ts';
import { prepareGeneratedImages, type PreparedGeneratedImages } from '../../aiImages/prepareGeneratedImages.ts';
import { prepareEditedImages, type PreparedEditedImages } from '../../aiImages/prepareEditedImages.ts';
import { prepareConvertedImages, type PreparedConvertedImages } from '../../imageToGraphic/prepareConvertedImages.ts';
import type { ImageRecognizer } from '../recognition/types.ts';
import type { ImageService } from '../image/types.ts';
import type { CreativeNeuroDB } from '../../db/index.ts';
import { isAbortError } from '../isAbortError.ts';
import { MAX_MODEL_CALLS_PER_RESPONSE } from './aiChatConfig.ts';
import { SYSTEM_PROMPT } from './systemPrompt.ts';
import { nextPaint } from './nextPaint.ts';
import { diffCanvas, snapshotCanvas } from './canvasChanges.ts';
import { createDiagramAutoLayout } from './diagramAutoLayout.ts';
import { createDiagramStepPlacement } from './diagramStepPlacement.ts';
import { CreatedDiagrams } from './createdInResponse.ts';
import type {
  ChatEvent,
  ChatModel,
  ChatResponseEnd,
  ChatResponseResult,
  ChatToolCall,
  ChatToolResult,
  ConversationEntry,
} from './types.ts';

export interface RunChatResponseInput {
  store: CanvasToolStore;
  model: ChatModel;
  userText: string;
  /** Sent to the model with the message but not part of what the user typed (#280). */
  userContext?: string;
  /** The conversation so far (earlier turns), oldest first. */
  history?: readonly ConversationEntry[];
  onEvent?: (event: ChatEvent) => void;
  /** Aborting stops the response: the model call in flight is cancelled and no more tools run. */
  signal?: AbortSignal;
  /** Default `MAX_MODEL_CALLS_PER_RESPONSE`. */
  maxModelCalls?: number;
  /** Default: every canvas tool. */
  tools?: readonly CanvasToolDefinition[];
  /** The project's image Assets for `create_image`, loaded before each batch. Default: none. */
  loadAssets?: (projectId: string) => Promise<ImageAssetLookup>;
  /**
   * What the user sees of the current Page, asked before each batch: new objects without a
   * position go to a free spot there (#278). Default: none (they go to a fixed spot).
   */
  getVisibleArea?: () => VisibleArea | undefined;
  /** Brings objects into view; called with the objects a batch placed beside a full visible area. */
  revealObjects?: (ids: string[]) => void;
  /** Default `SYSTEM_PROMPT`. */
  system?: string;
  /** The image service for `generate_image` (#287), asked when a batch needs it. Default: none (such calls fail). */
  getImageService?: () => ImageService;
  /** The image recognizer for `convert_image_to_graphic` (#311), asked when a batch needs it. Default: none (such calls fail). */
  getRecognizer?: () => ImageRecognizer;
  /** Where generated images are stored. Default: the app's database (tests pass an in-memory one). */
  imageDatabase?: CreativeNeuroDB;
}

export async function runChatResponse(input: RunChatResponseInput): Promise<ChatResponseResult> {
  const {
    store,
    model,
    signal,
    maxModelCalls = MAX_MODEL_CALLS_PER_RESPONSE,
    tools = canvasToolDefinitions,
    system = SYSTEM_PROMPT,
  } = input;
  const emit = (event: ChatEvent) => input.onEvent?.(event);
  const projectId = store.getState().project.id;
  const added: ConversationEntry[] = [
    input.userContext ? { role: 'user', text: input.userText, context: input.userContext } : { role: 'user', text: input.userText },
  ];
  const createdDiagrams = new CreatedDiagrams();
  // Every Diagram this response creates is laid out after each batch that draws in it (#279).
  const diagramAutoLayout = createDiagramAutoLayout(createdDiagrams);
  // A step added to a Diagram that was already there goes next to the step it is linked to (#282).
  const diagramStepPlacement = createDiagramStepPlacement(store, createdDiagrams);
  // What the response draws on the Page without a position is one block, over all of its batches (#281).
  let block: readonly string[] = [];
  const finish = (end: ChatResponseEnd): ChatResponseResult => ({ end, added });
  const interrupted = (): ChatResponseEnd | null => {
    if (signal?.aborted) return { kind: 'stopped' };
    if (store.getState().project.id !== projectId) return { kind: 'project-changed' };
    return null;
  };

  for (let calls = 0; calls < maxModelCalls; calls++) {
    const before = interrupted();
    if (before) return finish(before);

    emit({ type: 'status', status: 'thinking' });
    let reply;
    try {
      reply = await model.generate(
        {
          system,
          canvas: readCanvas(store, {}),
          conversation: [...(input.history ?? []), ...added],
          tools,
        },
        { signal },
      );
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) return finish({ kind: 'stopped' });
      return finish({ kind: 'error', error });
    }
    const after = interrupted();
    if (after) return finish(after);

    added.push({ role: 'model', text: reply.text, toolCalls: reply.toolCalls, providerContent: reply.providerContent });
    if (reply.text) emit({ type: 'text', text: reply.text });
    if (reply.toolCalls.length === 0) return finish({ kind: 'done' });

    emit({ type: 'status', status: 'editing' });
    // Let the panel paint "editing" before the (synchronous) batch runs.
    await nextPaint();
    let assets: ImageAssetLookup | undefined;
    if (input.loadAssets && reply.toolCalls.some((call) => call.name === 'create_image')) {
      try {
        assets = await input.loadAssets(projectId);
      } catch {
        assets = undefined; // create_image then reports the Asset as unknown
      }
    }
    // #287: generate_image needs the network, which a synchronous batch cannot wait for: make those images first.
    let images: PreparedGeneratedImages | undefined;
    if (reply.toolCalls.some((call) => call.name === 'generate_image')) {
      images = await prepareGeneratedImages({
        calls: reply.toolCalls,
        service: input.getImageService?.(),
        projectId,
        signal,
        database: input.imageDatabase,
      });
    }
    // #290: edit_image likewise, before the batch.
    let edits: PreparedEditedImages | undefined;
    if (reply.toolCalls.some((call) => call.name === 'edit_image')) {
      edits = await prepareEditedImages({
        calls: reply.toolCalls,
        store,
        service: input.getImageService?.(),
        signal,
        database: input.imageDatabase,
      });
    }
    // #311: convert_image_to_graphic likewise (recognizing needs the network); nothing is stored, so nothing to discard.
    let conversions: PreparedConvertedImages | undefined;
    if (reply.toolCalls.some((call) => call.name === 'convert_image_to_graphic')) {
      conversions = await prepareConvertedImages({ calls: reply.toolCalls, store, recognizer: input.getRecognizer?.(), signal, database: input.imageDatabase });
    }
    const late = interrupted();
    if (late) {
      await images?.discard();
      await edits?.discard();
      // The tool calls never ran: keep only the reply's text, so the next turn has no unanswered call.
      added.pop();
      if (reply.text) added.push({ role: 'model', text: reply.text, toolCalls: [] });
      return finish(late);
    }
    // The batch runs synchronously, so a new top of the Undo history is the batch's own entry.
    const snapshot = snapshotCanvas(store);
    const topBefore = store.temporal.getState().pastStates.at(-1);
    const result = executeCanvasToolCalls(store, reply.toolCalls, {
      assets,
      followUp: (ran) => {
        createdDiagrams.record(ran);
        return [...diagramAutoLayout(ran), ...diagramStepPlacement(ran)];
      },
      visibleArea: input.getVisibleArea?.(),
      earlierBlock: block,
      preparedImages: images?.images,
      preparedEdits: edits?.images,
      preparedConversions: conversions?.conversions,
    });
    if (!result.ok) {
      await images?.discard();
      await edits?.discard();
    }
    if (result.ok) block = result.block ?? block;
    const topAfter = store.temporal.getState().pastStates.at(-1);
    const historyEntry = result.ok && topAfter && topAfter !== topBefore ? topAfter : undefined;
    emit({
      type: 'toolBatch',
      calls: reply.toolCalls,
      result,
      changes: diffCanvas(snapshot, snapshotCanvas(store)),
      ...(historyEntry ? { historyEntry } : {}),
    });
    if (result.placedBeside) input.revealObjects?.(result.placedBeside);
    added.push({ role: 'tool', results: toolResults(reply.toolCalls, result) });
  }
  return finish({ kind: 'step-limit', limit: maxModelCalls });
}

/** What the model is told about each call of a batch. */
function toolResults(calls: readonly ChatToolCall[], batch: CanvasToolBatchResult): ChatToolResult[] {
  return batch.results.map((result, index) => ({
    id: calls[index]?.id,
    name: result.name,
    response: describeResult(result),
  }));
}

function describeResult(result: CanvasToolCallResult): Record<string, unknown> {
  switch (result.status) {
    case 'ok':
      return { status: 'ok', result: result.result };
    case 'error':
      return { status: 'error', error: result.error };
    case 'rolledBack':
      return { status: 'rolledBack', note: 'Undone because a later call in the same batch failed; IDs it returned no longer exist.' };
    case 'skipped':
      return { status: 'skipped', note: 'Not run because an earlier call in the same batch failed.' };
  }
}
