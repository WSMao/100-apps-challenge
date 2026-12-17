/**
 * Tools that show an external AI (and its user) what was drawn (#335): `get_link`, the address that opens a project on a
 * Page in Neuro, and `get_preview`, a PNG screenshot of a Page made on the server (see `renderPagePreview`).
 */
import { fromJsonSchema, type McpServer } from '@modelcontextprotocol/server';
import { shareableLink } from '../src/workspace/cloudLinks.ts';
import { refusalByLimit } from './mcpRequestLimit';
import { buildPreviewSvg } from './previewSvg';
import { renderSvgToPng } from './svgToPng';
import type { McpScope } from './mcpServer';

const notFound = (projectId: string) =>
  failure(`Project "${projectId}" was not found among your cloud projects. Use list_projects to see the ids that exist.`);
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
      const limited = await refusalByLimit(scope.limiter);
      if (limited) return limited;
      const record = await scope.repository.load(projectId);
      if (!record) return failure(`Project "${projectId}" was not found among your cloud projects. Use list_projects to see the ids that exist.`);
      const page = pageId ?? record.activePageId;
      if (!record.pages[page]) return failure(`Page "${page}" does not exist in project "${projectId}". Use get_project to see its pages.`);
      if (!scope.appUrl) return failure('The public address of Neuro is not known to this server, so no link can be made.');
      const url = shareableLink(new URL(scope.appUrl), projectId, page);
      return { content: [{ type: 'text' as const, text: JSON.stringify({ projectId, pageId: page, url }, null, 2) }] };
    },
  );

  server.registerTool(
    'get_preview',
    {
      description:
        'Returns a PNG screenshot of one Page of the signed-in user\'s cloud project (the given pageId, else the project\'s active Page), ' +
        'or only of some objects on it (objectIds, with the connectors between them), so you can check the drawing without opening Neuro. ' +
        'Images stored in the project are included; one that is too large is left out and listed under skippedImages. ' +
        'Also returns the link that opens the Page.',
      inputSchema: fromJsonSchema<{ projectId: string; pageId?: string; objectIds?: string[] }>({
        type: 'object',
        properties: {
          projectId: { type: 'string', description: 'The project id from list_projects or create_project.' },
          pageId: { type: 'string', description: 'The Page to show. Default: the project\'s active Page.' },
          objectIds: { type: 'array', items: { type: 'string' }, description: 'Show only these objects of the Page (ids from read_canvas). Default: the whole Page.' },
        },
        required: ['projectId'],
        additionalProperties: false,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ projectId, pageId, objectIds }) => {
      const limited = await refusalByLimit(scope.limiter);
      if (limited) return limited;
      const record = await scope.repository.load(projectId);
      if (!record) return notFound(projectId);
      const page = pageId ?? record.activePageId;
      const built = await buildPreviewSvg({ record, pageId: page, objectIds, images: scope.images });
      if (built.kind === 'page-not-found') return failure(`Page "${page}" does not exist in project "${projectId}". Use get_project to see its pages.`);
      if (built.kind === 'objects-not-found') return failure(`No object with id ${built.ids.map((id) => `"${id}"`).join(', ')} on Page "${page}". Use read_canvas to see the ids.`);
      if (built.kind === 'too-complex') {
        return failure(
          built.reason === 'objects'
            ? 'This Page has too many objects for a screenshot. Pass objectIds to show only some of them.'
            : 'The drawing is too detailed for a screenshot. Pass objectIds to show only some of the objects.',
        );
      }
      let png: Uint8Array;
      try {
        png = renderSvgToPng(built.svg);
      } catch {
        return failure('The screenshot could not be drawn on the server. Try again, or choose fewer objects.');
      }
      const url = scope.appUrl ? shareableLink(new URL(scope.appUrl), projectId, page) : undefined;
      return {
        content: [
          { type: 'image' as const, data: Buffer.from(png).toString('base64'), mimeType: 'image/png' },
          { type: 'text' as const, text: JSON.stringify({ projectId, pageId: page, url, skippedImages: built.skippedImages }, null, 2) },
        ],
      };
    },
  );
}
