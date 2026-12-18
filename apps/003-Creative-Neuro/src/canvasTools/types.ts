/**
 * Canvas Tools - public types
 * Path: src/canvasTools/types.ts
 */
import type { BoundProjectStore } from '../store/projectStore.ts';
import type { ToolObjectSchema } from './schema.ts';
import type { BatchPlacement } from './placement.ts';
import type { ImageGenerationRequest } from '../ai/image/types.ts';
import type { DiagramDocument, MindMapDocument } from '../types/index.ts';

/** The store the tools act on (the app passes `useProjectStore`; nothing else is imported). */
export type CanvasToolStore = BoundProjectStore;

/** What a model is told about a tool: name, English description, JSON Schema parameters. */
export interface CanvasToolDefinition {
  name: string;
  description: string;
  parameters: ToolObjectSchema;
}

/** One tool call as an AI sends it (Gemini `functionCall` / MCP `tools/call` map onto this). */
export interface CanvasToolCall {
  name: string;
  args?: Record<string, unknown>;
}

/**
 * One entry per call, in call order. When a call fails the whole batch is undone: calls before it
 * become `rolledBack` (their changes, and any IDs they returned, no longer exist), the failing call
 * is `error` with the reason, and calls after it are `skipped`.
 */
export type CanvasToolCallResult =
  | { name: string; status: 'ok'; result: Record<string, unknown> }
  | {
      name: string;
      status: 'error';
      error: string;
      /** Set when the call was refused because of a Lock: the locked object (itself, or a locked Frame / Diagram / MindMap containing the target). */
      locked?: LockedObjectInfo;
    }
  | { name: string; status: 'rolledBack' }
  | { name: string; status: 'skipped' };

export interface CanvasToolBatchResult {
  /** True when every call succeeded and the batch is on the canvas as one Undo step. */
  ok: boolean;
  results: CanvasToolCallResult[];
  /**
   * New objects the tools placed beside the visible area because it had no free spot for them
   * (only on success, and only when a `visibleArea` was given). The UI scrolls them into view.
   */
  placedBeside?: string[];
  /**
   * The Page objects placed as one block (#281): those this batch placed without a position, plus
   * `ExecuteOptions.earlierBlock`. Pass it as `earlierBlock` to a later batch of the same block.
   * Only on success, and only when a `visibleArea` was given.
   */
  block?: string[];
}

/** The part of the current Page the user sees, in Page coordinates (it follows the pan and zoom). */
export interface VisibleArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** An image Asset a tool may place (see `loadProjectAssets`). */
export interface ImageAssetInfo {
  fileName?: string;
  /** Natural size of the image in px, when known. */
  width?: number;
  height?: number;
  /**
   * What the image was generated from, when an AI generated it (#292). `create_image` records it on the
   * new Image as `data.aiImage`, so only AI-generated Images can be regenerated (#288). The caller that
   * generated the image puts it here; it is not a tool argument, so a model cannot make it up.
   */
  generation?: ImageGenerationRequest;
}

/** The current project's image Assets by id. */
export type ImageAssetLookup = ReadonlyMap<string, ImageAssetInfo>;

/**
 * An image a caller made before the batch ran, for a tool that needs the network (#287): batches are
 * synchronous, so the caller does the async work first and the tool only places the result.
 * `ExecuteOptions.preparedImages` holds one per such call, in call order; the tool takes the next one.
 */
export type PreparedImage =
  | { ok: true; assetId: string; info: ImageAssetInfo }
  | { ok: false; error: string };

/**
 * A converted Image a caller made before the batch (#305, spec #253), for `convert_image_to_graphic`:
 * `ExecuteOptions.preparedConversions` holds one per call, in call order. `kind: 'mindmap'` places a MindMap (#307).
 */
export type PreparedConversion =
  | { ok: true; kind: 'diagram'; document: DiagramDocument; nodeData?: PreparedConversionNodeData }
  | { ok: true; kind: 'mindmap'; document: MindMapDocument; nodeData?: PreparedConversionNodeData }
  | { ok: false; error: string };

/** The title / label the placed object carries (#253 review: the editable preview's header fields), set in the same step. */
export interface PreparedConversionNodeData {
  title?: string;
  label?: string;
}

export interface CanvasToolContext {
  store: CanvasToolStore;
  /** The project's image Assets (`ExecuteOptions.assets`); empty when the caller gave none. */
  assets: ImageAssetLookup;
  /** Where the batch's new objects go (`ExecuteOptions.visibleArea`; see ./placement.ts). Tools use `placeFromPayload`. */
  placement: BatchPlacement;
  /** Images made before the batch for `generate_image` calls, in call order (a queue the tools consume). */
  preparedImages: PreparedImage[];
  /** Edited pictures made before the batch for `edit_image` calls, in call order (#290). */
  preparedEdits: PreparedImage[];
  /** Converted Images made before the batch for `convert_image_to_graphic` calls, in call order (#305). */
  preparedConversions: PreparedConversion[];
}

/**
 * A tool: its definition plus how it runs. `run` receives arguments already validated against
 * `definition.parameters`, changes the store only through store actions, and throws
 * `CanvasToolError` (or any Error) to reject the call.
 */
export interface CanvasTool<Args = any> {
  definition: CanvasToolDefinition;
  run: (ctx: CanvasToolContext, args: Args) => Record<string, unknown>;
}

/** A tool's reason for rejecting a call, reported to the model as is. */
export class CanvasToolError extends Error {}

/** The locked object that made a call fail (ADR-0001, GLOSSARY "Lock"). */
export interface LockedObjectInfo {
  id: string;
  /** Node type (shape, frame, diagram, …). */
  type?: string;
  /** Its text or title, when it has one. */
  name?: string;
}

/** A call refused because of a Lock; `locked` names the object carrying the Lock. */
export class CanvasToolLockedError extends CanvasToolError {
  constructor(message: string, readonly locked: LockedObjectInfo) {
    super(message);
  }
}
