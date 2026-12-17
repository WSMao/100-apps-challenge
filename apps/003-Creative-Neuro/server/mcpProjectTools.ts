/**
 * Tools that find the user's cloud projects and pages (#330). Read-only. They see only what the scope's repository
 * returns (the user's own cloud projects) and never a local project.
 */
import { fromJsonSchema, type McpServer } from '@modelcontextprotocol/server';
import type { ProjectRecord } from '../src/types/projectRecord.ts';
import type { McpScope } from './mcpServer';

interface PageInfo {
  id: string;
  title: string;
  order: number;
  hidden: boolean;
}

interface ProjectInfo {
  id: string;
  name: string;
  description: string;
  updatedAt: string;
  pageCount: number;
  pages: PageInfo[];
}

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] });
const failure = (message: string) => ({ isError: true, content: [{ type: 'text' as const, text: message }] });

function pagesOf(record: ProjectRecord): PageInfo[] {
  return Object.values(record.pages)
    .sort((a, b) => a.order - b.order)
    .map((page) => ({ id: page.id, title: page.title ?? page.name ?? '', order: page.order, hidden: page.hidden === true }));
}

function infoOf(record: ProjectRecord): ProjectInfo {
  const pages = pagesOf(record);
  return {
    id: record.id,
    name: record.name,
    description: record.description ?? '',
    updatedAt: new Date(record.updatedAt).toISOString(),
    pageCount: pages.length,
    pages,
  };
}

export function registerProjectTools(server: McpServer, scope: McpScope): void {
  server.registerTool(
    'list_projects',
    {
      description:
        'Lists the signed-in user\'s Creative-Neuro cloud projects, most recently updated first, each with its pages ' +
        '(id, title, order). Projects stored only on the user\'s device are not included. Use the returned ids with other tools.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const summaries = (await scope.repository.list())
        .filter((summary) => summary.locationKind === undefined || summary.locationKind === 'cloud')
        .sort((a, b) => b.updatedAt - a.updatedAt);
      const records = await Promise.all(summaries.map((summary) => scope.repository.load(summary.id)));
      // A project that vanished or cannot be read between the list and the load is left out, not an error for the rest.
      const projects = records.filter((record): record is ProjectRecord => record !== null).map(infoOf);
      return text({ projects });
    },
  );

  server.registerTool(
    'get_project',
    {
      description:
        'Returns one of the signed-in user\'s cloud projects (name, description, last update and its pages) by id. ' +
        'Fails with a clear error when no such project exists in the user\'s cloud projects.',
      inputSchema: fromJsonSchema<{ projectId: string }>({
        type: 'object',
        properties: { projectId: { type: 'string', description: 'The project id from list_projects.' } },
        required: ['projectId'],
        additionalProperties: false,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ projectId }) => {
      const record = await scope.repository.load(projectId);
      if (!record) return failure(`Project "${projectId}" was not found among your cloud projects. Use list_projects to see the ids that exist.`);
      return text(infoOf(record));
    },
  );
}
