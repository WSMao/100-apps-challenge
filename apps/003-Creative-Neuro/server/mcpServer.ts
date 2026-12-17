/**
 * The Neuro MCP server (#330): the tool list an external AI sees. One `McpServer` is built per HTTP request
 * (`createMcpHandler` calls the factory per request), for one verified user, so nothing is shared between users or
 * requests.
 *
 * THE SEAM FOR LATER TICKETS: a tool group is an `McpToolModule`, `(server, scope) => void`, that registers its tools on
 * the server. The scope carries the verified user and the user's own cloud Project Repository; tools read and write
 * projects only through it (ADR-0011). #332 (canvas tools), #333, #334-#336 add modules to `DEFAULT_TOOL_MODULES`
 * (or pass their own list to `createMcpFunction`); this file does not change.
 */
import { McpServer } from '@modelcontextprotocol/server';
import type { ProjectRepository } from '../src/db/index.ts';
import type { McpPrincipal } from './mcpAuth';
import { registerProjectTools } from './mcpProjectTools';

export interface McpScope extends McpPrincipal {
  /** The user's own cloud projects (Row Level Security applies underneath). */
  repository: ProjectRepository;
}

export type McpToolModule = (server: McpServer, scope: McpScope) => void;

export const DEFAULT_TOOL_MODULES: readonly McpToolModule[] = [registerProjectTools];

export const MCP_SERVER_NAME = 'creative-neuro';

export function createNeuroMcpServer(scope: McpScope, modules: readonly McpToolModule[] = DEFAULT_TOOL_MODULES): McpServer {
  const server = new McpServer(
    { name: MCP_SERVER_NAME, version: '0.1.0' },
    {
      instructions:
        'Creative-Neuro is a visual thinking tool. These tools work on the signed-in user\'s cloud projects only: ' +
        'start with list_projects to find a project and its pages.',
    },
  );
  for (const register of modules) register(server, scope);
  return server;
}
