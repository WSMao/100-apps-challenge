/**
 * Canvas Tools (spec #248): the UI-less, provider-independent way an AI reads and changes the
 * canvas. Both the built-in AI and MCP go through this module only.
 * Path: src/canvasTools/index.ts
 *
 * Public interface:
 * - `canvasToolDefinitions`: name, English description and JSON Schema parameters of every tool
 * - `readCanvas(store, scope)`: a compact summary of the current Page (also the `read_canvas` tool)
 * - `executeCanvasToolCalls(store, calls, options)`: runs a batch in order and reports each call. The whole
 *   batch is one Undo step; if any call fails the canvas goes back to where the batch started.
 *   With `visibleArea`, new objects without a position go to a free spot the user can see (#278);
 *   those of one batch (with `earlierBlock`, of several batches) are laid out together and placed
 *   there as one block (#281).
 *
 * To add a tool: write a `CanvasTool` in ./tools/ and list it in `canvasTools`.
 */
import type {
  CanvasTool,
  CanvasToolBatchResult,
  CanvasToolCall,
  CanvasToolCallResult,
  CanvasToolContext,
  CanvasToolDefinition,
  CanvasToolStore,
  ImageAssetLookup,
  PreparedImage,
  PreparedConversion,
  PreparedConversionNodeData,
  VisibleArea,
} from './types.ts';
import { CanvasToolLockedError } from './types.ts';
import { validateArgs } from './schema.ts';
import { BatchRefs } from './refs.ts';
import { BatchPlacement } from './placement.ts';
import { beginHistoryStep } from '../store/historyGesture.ts';
import { createShapeTool } from './tools/createShape.ts';
import { readCanvasTool } from './tools/readCanvas.ts';
import { updateObjectTool } from './tools/updateObject.ts';
import { deleteObjectsTool } from './tools/deleteObjects.ts';
import {
  addMindMapChildrenTool,
  addMindMapSiblingTool,
  createMindMapTool,
  deleteMindMapNodesTool,
  updateMindMapNodeTool,
} from './tools/mindMap.ts';
import { addMindMapBoundaryTool, addMindMapFloatingNodeTool, addMindMapSummaryTool } from './tools/mindMapStructure.ts';
import { createConnectorTool, deleteConnectorTool, updateConnectorTool } from './tools/connector.ts';
import { alignObjectsTool, autoLayoutPageTool, moveObjectsTool, setZOrderTool } from './tools/layout.ts';
import { diagramTools } from './tools/diagram.ts';
import { diagramFrameTools } from './tools/diagramFrame.ts';
import { createTextTool } from './tools/createText.ts';
import { createImageTool } from './tools/createImage.ts';
import { generateImageTool } from './tools/generateImage.ts';
import { editImageTool } from './tools/editImage.ts';
import { convertImageTool } from './tools/convertImage.ts'; // #305
import { createFrameTool, moveToFrameTool } from './tools/frame.ts';
import { createLogicalGroupTool, ungroupLogicalGroupTool } from './tools/logicalGroup.ts';

export type * from './types.ts';
export type { ToolSchema, ToolObjectSchema } from './schema.ts';
export { CanvasToolError, CanvasToolLockedError } from './types.ts';
export { readCanvas } from './read.ts';
export { objectName } from './objectName.ts';
export type { ReadScope, PageSummary, ObjectSummary, ConnectorSummary, LogicalGroupSummary, DiagramSummary, DiagramFrameSummary } from './read.ts';
export { loadProjectAssets } from './assets.ts';
export type { ImageAssetSource, ImageAssetEntry } from './assets.ts';
export type {
  MindMapSummary,
  MindMapTopicSummary,
  MindMapSummarySummary,
  MindMapBoundarySummary,
} from './readMindMap.ts';

export const canvasTools: readonly CanvasTool[] = [
  readCanvasTool,
  createShapeTool,
  updateObjectTool,
  deleteObjectsTool,
  createConnectorTool,
  updateConnectorTool,
  deleteConnectorTool,
  ...diagramTools,
  ...diagramFrameTools,
  createMindMapTool,
  addMindMapChildrenTool,
  addMindMapSiblingTool,
  updateMindMapNodeTool,
  deleteMindMapNodesTool,
  moveObjectsTool,
  alignObjectsTool,
  setZOrderTool,
  autoLayoutPageTool,
  createTextTool,
  createImageTool,
  generateImageTool, // #287
  editImageTool, // #290
  convertImageTool, // #305
  createFrameTool,
  moveToFrameTool,
  createLogicalGroupTool,
  ungroupLogicalGroupTool,
  addMindMapFloatingNodeTool,
  addMindMapSummaryTool,
  addMindMapBoundaryTool,
];

export const canvasToolDefinitions: readonly CanvasToolDefinition[] = canvasTools.map(
  (tool) => tool.definition
);

export interface ExecuteOptions {
  /** The tools this batch may call. Default: `canvasTools`. */
  tools?: readonly CanvasTool[];
  /**
   * The project's image Assets, for `create_image` (Assets live in IndexedDB, which is async, so
   * the caller loads them first: `await loadProjectAssets(projectId, source)`). Default: none.
   */
  assets?: ImageAssetLookup;
  /**
   * What the user sees of the current Page, in Page coordinates. New objects the model gives no
   * position go to a free spot inside it (beside it when it is full; see `placedBeside`). Those of
   * one batch form one block: after the batch (and `followUp`) they get the Page Auto Layout among
   * themselves, and the block as a whole goes to a free spot (#281).
   * Default: none, and such objects go to a fixed spot (100, 100).
   */
  visibleArea?: VisibleArea;
  /**
   * Called once every call of the batch has succeeded, before the batch is committed: returns more
   * calls to run inside the same Undo step (e.g. an Auto Layout the caller always wants after
   * certain edits). They are not listed in the batch's results, and one that fails is left out
   * without undoing the batch. Default: none.
   */
  followUp?: (ran: readonly RanCanvasToolCall[]) => readonly CanvasToolCall[];
  /**
   * Page objects earlier batches placed without a position that form one block with this batch's
   * (the chat passes one response's `block`): when this batch places objects that way too, the
   * whole block is laid out and placed again, inside this batch's Undo step (#281). Default: none.
   */
  earlierBlock?: readonly string[];
  /**
   * The images `generate_image` calls place, made before the batch (generating is async; see
   * `prepareGeneratedImages` in src/aiImages/): one per call, in call order (#287). Default: none, and
   * such a call is rejected.
   */
  preparedImages?: readonly PreparedImage[];
  /** The pictures `edit_image` calls attach as pending new images, made before the batch, one per call in call order (#290). */
  preparedEdits?: readonly PreparedImage[];
  /** The converted Images `convert_image_to_graphic` calls place, made before the batch, one per call in call order (#305). */
  preparedConversions?: readonly PreparedConversion[];
}

/** A call that ran in a batch: its arguments (with batch `ref` names resolved to IDs) and result. */
export interface RanCanvasToolCall {
  name: string;
  args: Record<string, unknown>;
  result: unknown;
}

export function executeCanvasToolCalls(
  store: CanvasToolStore,
  calls: readonly CanvasToolCall[],
  { tools = canvasTools, assets = new Map(), visibleArea, followUp, earlierBlock, preparedImages = [], preparedEdits = [], preparedConversions = [] }: ExecuteOptions = {}
): CanvasToolBatchResult {
  const step = beginHistoryStep(store);
  const placement = new BatchPlacement(visibleArea, earlierBlock);
  const ctx: CanvasToolContext = { store, assets, placement, preparedImages: [...preparedImages], preparedEdits: [...preparedEdits], preparedConversions: [...preparedConversions] };
  const refs = new BatchRefs();
  const results: CanvasToolCallResult[] = [];
  const ran: RanCanvasToolCall[] = [];
  for (const [index, call] of calls.entries()) {
    const result = runCall(ctx, tools, refs, call, ran);
    if (result.status === 'error') {
      step.rollback();
      return {
        ok: false,
        results: [
          ...results.map(({ name }) => ({ name, status: 'rolledBack' as const })),
          result,
          ...calls.slice(index + 1).map(({ name }) => ({ name, status: 'skipped' as const })),
        ],
      };
    }
    results.push(result);
  }
  for (const call of followUp?.(ran) ?? []) runCall(ctx, tools, refs, call, []);
  placement.placeBlock(store);
  step.commit();
  const placedBeside = [...placement.placedBeside];
  return {
    ok: true,
    results,
    ...(placedBeside.length > 0 ? { placedBeside } : {}),
    ...(placement.block.length > 0 ? { block: [...placement.block] } : {}),
  };
}

function runCall(
  ctx: CanvasToolContext,
  tools: readonly CanvasTool[],
  refs: BatchRefs,
  call: CanvasToolCall,
  ran: RanCanvasToolCall[]
): CanvasToolCallResult {
  const { name } = call;
  const tool = tools.find((t) => t.definition.name === name);
  if (!tool) {
    const known = tools.map((t) => t.definition.name).join(', ');
    return { name, status: 'error', error: `unknown tool "${name}" (known: ${known})` };
  }
  const problem = validateArgs(tool.definition.parameters, call.args ?? {});
  if (problem) return { name, status: 'error', error: problem };
  const args = refs.resolve(call.args ?? {}) as Record<string, unknown>;
  try {
    refs.checkNew(args);
    const result = tool.run(ctx, args);
    refs.record(args, result);
    ran.push({ name, args, result });
    return { name, status: 'ok', result };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof CanvasToolLockedError) return { name, status: 'error', error: message, locked: error.locked };
    return { name, status: 'error', error: message };
  }
}
