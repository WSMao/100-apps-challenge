/**
 * One batch of canvas tool calls on a cloud project (#332): load the project into a NEW Project Store, run the real Canvas
 * Tools (the same `executeCanvasToolCalls` the built-in AI uses, with the same Diagram follow-ups), save the result back with
 * the Epic 01 / 07 version check. No canvas operation is reimplemented here and nothing is shared between batches.
 *
 * No AI service is involved, so a batch never uses AI credit. Tools that need Gemini (#337) are not in `MCP_CANVAS_TOOLS`.
 */
import {
  canvasTools,
  executeCanvasToolCalls,
  loadProjectAssets,
  type CanvasTool,
  type CanvasToolBatchResult,
  type CanvasToolCall,
  type ImageAssetLookup,
  type ImageAssetSource,
} from '../src/canvasTools/index.ts';
import { createProjectStore, type BoundProjectStore } from '../src/store/projectStore.ts';
import { createDiagramAutoLayout } from '../src/ai/chat/diagramAutoLayout.ts';
import { createDiagramStepPlacement } from '../src/ai/chat/diagramStepPlacement.ts';
import { CreatedDiagrams } from '../src/ai/chat/createdInResponse.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';
import type { VersionedProjectRepository } from './rowsProjectRepository';
import { createDiagramFromMermaidTool } from './mcpMermaidTool';
import { saveKeepingUndo } from './mcpUndo';
import type { UndoSnapshots } from './mcpUndoSnapshots';

/** Canvas tools that call Gemini: they come with the image tools ticket (#337), not here. */
const GEMINI_TOOLS = new Set(['generate_image', 'edit_image', 'convert_image_to_graphic']);

export const MCP_CANVAS_TOOLS: readonly CanvasTool[] = [
  ...canvasTools.filter((tool) => !GEMINI_TOOLS.has(tool.definition.name)),
  createDiagramFromMermaidTool, // MCP-only (#334)
];

type State = ReturnType<BoundProjectStore['getState']>;

export function storeOfRecord(record: ProjectRecord): BoundProjectStore {
  const store = createProjectStore();
  store.getState().setProject(record, record.pages, record.nodes, record.edges, record.boards);
  return store;
}

/** The project as it is in the store now (the saved document: everything else in the store is UI state). */
export function recordOfStore(state: State, updatedAt = Date.now()): ProjectRecord {
  return {
    ...state.project,
    activePageId: state.activePageId,
    boards: state.boards,
    pages: state.pages,
    nodes: state.nodes,
    edges: state.edges,
    location: { kind: 'cloud' },
    updatedAt,
  };
}

/** What a save would write, so a batch that changed nothing (a read) is not saved. */
const fingerprintOf = (state: State): string => JSON.stringify(recordOfStore(state, 0));

export type BatchOutcome =
  | { kind: 'project-not-found' }
  | { kind: 'page-not-found'; pageId: string }
  | { kind: 'conflict' }
  | { kind: 'ran'; batch: CanvasToolBatchResult; saved: boolean; /** Saved, and the previous version was kept for undo (#336). */ undoKept?: boolean };

export interface BatchRequest {
  repository: VersionedProjectRepository;
  /** Where `create_image` finds the project's images (cloud files); loaded only when a call needs them. */
  assets?: ImageAssetSource;
  /** Where the project's previous version is kept before a changing batch (#336). Absent: no undo. */
  snapshots?: UndoSnapshots;
  projectId: string;
  /** The Page to draw on; default: the project's active Page. */
  pageId?: string;
  calls: readonly CanvasToolCall[];
  now?: () => number;
}

export async function runCanvasBatch({ repository, assets, snapshots, projectId, pageId, calls, now = Date.now }: BatchRequest): Promise<BatchOutcome> {
  const loaded = await repository.loadVersioned(projectId);
  if (!loaded) return { kind: 'project-not-found' };
  const { record, version } = loaded;
  if (pageId !== undefined && !record.pages[pageId]) return { kind: 'page-not-found', pageId };

  const store = storeOfRecord(record);
  const originalPageId = store.getState().activePageId;
  const before = fingerprintOf(store.getState());
  // Choosing a Page un-hides it; a batch must leave each Page's `hidden` as it found it (a read must not look like a change).
  const hiddenBefore = Object.fromEntries([originalPageId, ...(pageId !== undefined ? [pageId] : [])].map((id) => [id, record.pages[id]?.hidden] as const));
  if (pageId !== undefined) store.getState().setActivePage(pageId);

  let lookup: ImageAssetLookup | undefined;
  if (assets && calls.some((call) => call.name === 'create_image')) {
    try {
      lookup = await loadProjectAssets(projectId, assets);
    } catch {
      lookup = undefined; // create_image then reports the Asset as unknown, as in the app
    }
  }

  // Same Diagram follow-ups as the built-in AI's chat (#279, #282).
  const createdDiagrams = new CreatedDiagrams();
  const diagramAutoLayout = createDiagramAutoLayout(createdDiagrams);
  const diagramStepPlacement = createDiagramStepPlacement(store, createdDiagrams);
  const batch = executeCanvasToolCalls(store, calls, {
    tools: MCP_CANVAS_TOOLS,
    assets: lookup,
    followUp: (ran) => {
      createdDiagrams.record(ran);
      return [...diagramAutoLayout(ran), ...diagramStepPlacement(ran)];
    },
  });
  if (!batch.ok) return { kind: 'ran', batch, saved: false };

  // The Page the user has open stays what it was: targeting a Page for a batch is not choosing it for the app.
  store.getState().setActivePage(originalPageId);
  store.setState((state) => {
    for (const [id, hidden] of Object.entries(hiddenBefore)) {
      if (!state.pages[id]) continue;
      if (hidden === undefined) delete state.pages[id].hidden;
      else state.pages[id].hidden = hidden;
    }
  });
  const after = store.getState();
  if (fingerprintOf(after) === before) return { kind: 'ran', batch, saved: false };
  const kept = await saveKeepingUndo({ repository, snapshots, before: record, after: recordOfStore(after, now()), baseVersion: version });
  if (!kept.saved) return { kind: 'conflict' };
  return { kind: 'ran', batch, saved: true, undoKept: kept.undoKept };
}
