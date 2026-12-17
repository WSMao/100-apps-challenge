/**
 * Tools that show an external AI (and its user) what was drawn (#335): `get_link`, the address that opens a project on a
 * Page in Neuro, and `get_preview`, a PNG screenshot of a Page made on the server (see `renderPagePreview`).
 */
import { fromJsonSchema, type McpServer } from '@modelcontextprotocol/server';
import { shareableLink } from '../src/workspace/cloudLinks.ts';
import type { McpScope } from './mcpServer';

const failure = (message: string) => ({ isError: true, content: [{ type: 'text' as const, text: message }] });

export function registerPreviewTools(server: McpServer, scope: McpScope): void {
  server.registerTool(
    'get_link',
    {
      description:
        'Returns the address that opens one of the signed-in user\'s cloud projects in Creative-Neuro, straight on one Page ' +
        '(the given pageId, else the project\'s active Page). Give it to the user so they can open what was drawn.',
      inputSchema: fromJsonSchema<{ projectId: string; pageId?: string }>({
        type: 'object',
        properties: {
          projectId: { type: 'string', description: 'The project id from list_projects or create_project.' },
          pageId: { type: 'string', description: 'The Page to open (id from get_project / create_page). Default: the project\'s active Page.' },
        },
        required: ['projectId'],
        additionalProperties: false,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ projectId, pageId }) => {
      const record = await scope.repository.load(projectId);
      if (!record) return failure(`Project "${projectId}" was not found among your cloud projects. Use list_projects to see the ids that exist.`);
      const page = pageId ?? record.activePageId;
      if (!record.pages[page]) return failure(`Page "${page}" does not exist in project "${projectId}". Use get_project to see its pages.`);
      if (!scope.appUrl) return failure('The public address of Neuro is not known to this server, so no link can be made.');
      const url = shareableLink(new URL(scope.appUrl), projectId, page);
      return { content: [{ type: 'text' as const, text: JSON.stringify({ projectId, pageId: page, url }, null, 2) }] };
    },
  );
}
