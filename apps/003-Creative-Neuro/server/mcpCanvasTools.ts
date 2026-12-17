/**
 * The canvas tools over MCP (#332): an external AI draws in the user's cloud projects with exactly the tools of the
 * built-in AI (Epic 01), without Neuro being open. This file only translates: the tool list (canvas tool name, description
 * and schema, plus which project / Page), the calls (one batch per request, see `runCanvasBatch`) and the results.
 *
 * Tools: every canvas tool except the Gemini ones (#337), `run_canvas_batch` (several calls in order, as one batch, so
 * `ref` names can link them), and the MCP-only `create_project`, `create_page`, `choose_target`. Reading (`read_canvas`:
 * the Page, or only some objects / a Diagram / a MindMap) is a canvas tool. Every call names its project; the Page is
 * optional (default: the project's active Page, which `choose_target` sets).
 */
import { fromJsonSchema, type McpServer } from '@modelcontextprotocol/server';
import type { CanvasTool, CanvasToolCall } from '../src/canvasTools/index.ts';
import type { ToolObjectSchema } from '../src/canvasTools/schema.ts';
import { createProjectStore } from '../src/store/projectStore.ts';
import type { McpScope } from './mcpServer';
import { refusalByLimit } from './mcpRequestLimit';
import { saveKeepingUndo } from './mcpUndo';
import { MCP_CANVAS_TOOLS, recordOfStore, runCanvasBatch, storeOfRecord, type BatchOutcome } from './mcpCanvasBatch';

const text = (value: unknown, isError = false) => ({ ...(isError ? { isError: true } : {}), content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] });
const failure = (message: string) => ({ isError: true, content: [{ type: 'text' as const, text: message }] });

const PROJECT_ID = { type: 'string', description: 'The project id from list_projects or create_project.' } as const;
const PAGE_ID = { type: 'string', description: 'The Page to draw on (id from list_projects / get_project / create_page). Default: the project\'s active Page.' } as const;

const notFound = (projectId: string) => failure(`Project "${projectId}" was not found among your cloud projects. Use list_projects to see the ids that exist.`);

const CONFLICT =
  'The project was changed in the cloud while this call was running (for example you or another app edited it), so nothing was saved. ' +
  'Nothing of this call was applied. Read the canvas again and retry the same call.';

function outcomeResult(outcome: BatchOutcome, projectId: string) {
  switch (outcome.kind) {
    case 'project-not-found':
      return notFound(projectId);
    case 'page-not-found':
      return failure(`Page "${outcome.pageId}" does not exist in project "${projectId}". Use get_project to see its pages.`);
    case 'conflict':
      return failure(CONFLICT);
    case 'ran':
      // The batch result is the one the built-in AI gets (statuses, errors, the Lock that refused a call).
      return text({ saved: outcome.saved, ...(outcome.saved && outcome.undoKept === false ? { undoKept: false } : {}), ...outcome.batch }, !outcome.batch.ok);
  }
}

/** The canvas tool's own schema with `projectId` and `pageId` in front. */
function withTarget(parameters: ToolObjectSchema) {
  return {
    type: 'object' as const,
    properties: { projectId: PROJECT_ID, pageId: PAGE_ID, ...parameters.properties },
    required: ['projectId', ...(parameters.required ?? [])],
    additionalProperties: false,
  };
}

export function registerCanvasTools(server: McpServer, scope: McpScope): void {
  /** Counts the request in the limit table; a refusal is the tool's answer. */
  const guarded = <A>(handler: (args: A) => Promise<ReturnType<typeof text>>) => async (args: A) => {
    return (await refusalByLimit(scope.limiter)) ?? handler(args);
  };

  const run = (projectId: string, pageId: string | undefined, calls: readonly CanvasToolCall[]) =>
    runCanvasBatch({ repository: scope.repository, assets: scope.assets, snapshots: scope.snapshots, projectId, pageId, calls }).then((outcome) => outcomeResult(outcome, projectId));

  for (const tool of MCP_CANVAS_TOOLS) registerOne(tool);
  function registerOne(tool: CanvasTool) {
    const { name, description, parameters } = tool.definition;
    server.registerTool(
      name,
      {
        description: `${description} Works on one of the signed-in user's cloud projects, saved straight into it.`,
        inputSchema: fromJsonSchema<Record<string, unknown>>(withTarget(parameters)),
        annotations: { readOnlyHint: name === 'read_canvas', openWorldHint: false },
      },
      guarded(async ({ projectId, pageId, ...args }: Record<string, unknown>) =>
        run(projectId as string, pageId as string | undefined, [{ name, args }]),
      ),
    );
  }

  server.registerTool(
    'run_canvas_batch',
    {
      description:
        'Runs several canvas tool calls in order as ONE batch on a cloud project: all of them are applied and saved together, ' +
        'or (if one fails) none. A call can name its result with "ref" and a later call can use that name instead of an id. ' +
        'Use this to draw something made of several parts. The result lists every call (ok / error / rolledBack / skipped).',
      inputSchema: fromJsonSchema<{ projectId: string; pageId?: string; calls: CanvasToolCall[] }>({
        type: 'object',
        properties: {
          projectId: PROJECT_ID,
          pageId: PAGE_ID,
          calls: {
            type: 'array',
            description: 'The calls, in order. `name` is a canvas tool name (see the tool list), `args` its arguments without projectId / pageId.',
            items: {
              type: 'object',
              properties: { name: { type: 'string' }, args: { type: 'object' } },
              required: ['name'],
              additionalProperties: false,
            },
          },
        },
        required: ['projectId', 'calls'],
        additionalProperties: false,
      }),
      annotations: { openWorldHint: false },
    },
    guarded(async ({ projectId, pageId, calls }: { projectId: string; pageId?: string; calls: CanvasToolCall[] }) => run(projectId, pageId, calls)),
  );

  server.registerTool(
    'create_project',
    {
      description: 'Creates a new empty cloud project with one Page and returns its id and the Page id. Then draw in it with the canvas tools.',
      inputSchema: fromJsonSchema<{ name?: string }>({
        type: 'object',
        properties: { name: { type: 'string', description: 'The project name. Default: "New Project".' } },
        additionalProperties: false,
      }),
      annotations: { openWorldHint: false },
    },
    guarded(async ({ name }: { name?: string }) => {
      const store = createProjectStore();
      const projectId = store.getState().createProject(name?.trim() || 'New Project');
      const record = recordOfStore(store.getState());
      await scope.repository.create(record);
      return text({ projectId, name: record.name, pageId: record.activePageId });
    }),
  );

  server.registerTool(
    'create_page',
    {
      description: 'Adds a new empty Page to one of your cloud projects and returns its id. The project\'s active Page stays as it was.',
      inputSchema: fromJsonSchema<{ projectId: string; title?: string }>({
        type: 'object',
        properties: { projectId: PROJECT_ID, title: { type: 'string', description: 'The Page title. Default: "Page N".' } },
        required: ['projectId'],
        additionalProperties: false,
      }),
      annotations: { openWorldHint: false },
    },
    guarded(async ({ projectId, title }: { projectId: string; title?: string }) => {
      const loaded = await scope.repository.loadVersioned(projectId);
      if (!loaded) return notFound(projectId);
      const store = storeOfRecord(loaded.record);
      const original = store.getState().activePageId;
      store.getState().addPage(title?.trim() || undefined);
      const pageId = store.getState().activePageId;
      store.getState().setActivePage(original);
      const kept = await saveKeepingUndo({ repository: scope.repository, snapshots: scope.snapshots, before: loaded.record, after: recordOfStore(store.getState()), baseVersion: loaded.version });
      if (!kept.saved) return failure(CONFLICT);
      return text({ projectId, pageId, title: store.getState().pages[pageId].title });
    }),
  );

  server.registerTool(
    'choose_target',
    {
      description:
        'Chooses the Page of a cloud project that canvas tools use when they are not given a pageId (it becomes the project\'s active Page, ' +
        'the one Neuro shows when the project is opened).',
      inputSchema: fromJsonSchema<{ projectId: string; pageId: string }>({
        type: 'object',
        properties: { projectId: PROJECT_ID, pageId: { type: 'string', description: 'A Page id of that project.' } },
        required: ['projectId', 'pageId'],
        additionalProperties: false,
      }),
      annotations: { idempotentHint: true, openWorldHint: false },
    },
    guarded(async ({ projectId, pageId }: { projectId: string; pageId: string }) => {
      const loaded = await scope.repository.loadVersioned(projectId);
      if (!loaded) return notFound(projectId);
      if (!loaded.record.pages[pageId]) return failure(`Page "${pageId}" does not exist in project "${projectId}". Use get_project to see its pages.`);
      const store = storeOfRecord(loaded.record);
      store.getState().setActivePage(pageId);
      const kept = await saveKeepingUndo({ repository: scope.repository, snapshots: scope.snapshots, before: loaded.record, after: recordOfStore(store.getState()), baseVersion: loaded.version });
      if (!kept.saved) return failure(CONFLICT);
      return text({ projectId, pageId });
    }),
  );
}
