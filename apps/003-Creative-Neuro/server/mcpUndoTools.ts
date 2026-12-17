/**
 * The MCP tool `undo_last_change` (#336): puts a cloud project back to how it was before the external AI's last batch, and
 * can be called again to step back further. Only the external AI's changes are kept (not the user's own edits in Neuro).
 */
import { fromJsonSchema, type McpServer } from '@modelcontextprotocol/server';
import type { McpScope } from './mcpServer';
import { refusalByLimit } from './mcpRequestLimit';
import { undoLastBatch } from './mcpUndo';

const answer = (text: string, isError = false) => ({ ...(isError ? { isError: true } : {}), content: [{ type: 'text' as const, text }] });

export function registerUndoTools(server: McpServer, scope: McpScope): void {
  server.registerTool(
    'undo_last_change',
    {
      description:
        'Undoes the last batch of changes made to a cloud project through these tools (one canvas call, run_canvas_batch, create_page or choose_target). ' +
        'Call it again to step back further. Refuses, changing nothing, when the project was edited in Neuro since that batch.',
      inputSchema: fromJsonSchema<{ projectId: string }>({
        type: 'object',
        properties: { projectId: { type: 'string', description: 'The project id from list_projects.' } },
        required: ['projectId'],
        additionalProperties: false,
      }),
      annotations: { destructiveHint: false, openWorldHint: false },
    },
    async ({ projectId }: { projectId: string }) => {
      const limited = await refusalByLimit(scope.limiter);
      if (limited) return limited;
      if (!scope.snapshots) return answer('Undo is not available on this server: nothing was kept to go back to.', true);
      const outcome = await undoLastBatch({ repository: scope.repository, snapshots: scope.snapshots, projectId });
      switch (outcome.kind) {
        case 'project-not-found':
          return answer(`Project "${projectId}" was not found among your cloud projects. Use list_projects to see the ids that exist.`, true);
        case 'nothing':
          return answer('There is nothing to undo: no earlier version of this project is kept (either no change was made through these tools yet, or the oldest kept versions were already restored).', true);
        case 'changed':
          return answer(
            'Nothing was undone: the project was changed since that batch (for example it was edited in Neuro), and putting the older version back would overwrite those changes. ' +
              'The earlier versions are no longer kept. Read the canvas to see what is there now.',
            true,
          );
        case 'invalid':
          return answer('Nothing was undone: the kept earlier version is not valid, so it was not put back. The kept versions of this project were dropped.', true);
        case 'undone':
          return answer(JSON.stringify({ undone: true, projectId, canUndoMore: outcome.remaining }, null, 2));
      }
    },
  );
}
