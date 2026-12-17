/**
 * Tools that find the user's cloud projects and pages (#330). Read-only. They see only what the scope's repository
 * returns (the user's own cloud projects) and never a local project.
 */
import { fromJsonSchema, type McpServer } from '@modelcontextprotocol/server';
import type { ProjectRecord } from '../src/types/projectRecord.ts';
import type { McpScope } from './mcpServer';
import { refusalByLimit } from './mcpRequestLimit';
import { pageOutlinesOf, type PageOutline, type ProjectOutline } from './rowsProjectRepository';

interface ProjectInfo {
  id: string;
  name: string;
  description: string;
  updatedAt: string;
  pageCount: number;
  pages: PageOutline[];
}

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] });
const failure = (message: string) => ({ isError: true, content: [{ type: 'text' as const, text: message }] });

function infoOf({ id, name, description, updatedAt, pages }: ProjectOutline): ProjectInfo {
  return { id, name, description: description ?? '', updatedAt: new Date(updatedAt).toISOString(), pageCount: pages.length, pages };
}

const outlineOf = (record: ProjectRecord): ProjectOutline => ({
  id: record.id,
  name: record.name,
  description: record.description ?? '',
  updatedAt: record.updatedAt,
  pages: pageOutlinesOf(record.pages),
});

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
      const limited = await refusalByLimit(scope.limiter);
      if (limited) return limited;
      if (scope.repository.listOutlines) return text({ projects: (await scope.repository.listOutlines()).map(infoOf) });
      // A repository without outlines: list, then load each one.
      const summaries = (await scope.repository.list())
        .filter((summary) => summary.locationKind === undefined || summary.locationKind === 'cloud')
        .sort((a, b) => b.updatedAt - a.updatedAt);
      const records = await Promise.all(summaries.map((summary) => scope.repository.load(summary.id)));
      // A project that vanished or cannot be read between the list and the load is left out, not an error for the rest.
      return text({ projects: records.filter((record): record is ProjectRecord => record !== null).map((record) => infoOf(outlineOf(record))) });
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
      const limited = await refusalByLimit(scope.limiter);
      if (limited) return limited;
      const record = await scope.repository.load(projectId);
      if (!record) return failure(`Project "${projectId}" was not found among your cloud projects. Use list_projects to see the ids that exist.`);
      return text(infoOf(outlineOf(record)));
    },
  );
}
