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
import type { ImageAssetSource } from '../src/canvasTools/index.ts';
import type { McpPrincipal } from './mcpAuth';
import { registerCanvasTools } from './mcpCanvasTools';
import { registerPreviewTools } from './mcpPreviewTools';
import { registerProjectTools } from './mcpProjectTools';
import type { PreviewImageSource } from './previewSvg';
import type { RequestLimiter } from './mcpRequestLimit';
import { registerUndoTools } from './mcpUndoTools';
import type { UndoSnapshots } from './mcpUndoSnapshots';
import type { VersionedProjectRepository } from './rowsProjectRepository';

export interface McpScope extends McpPrincipal {
  /** The user's own cloud projects (Row Level Security applies underneath). */
  repository: VersionedProjectRepository;
  /** The images of the user's cloud projects (#332), for tools that place an existing image. Absent: none. */
  assets?: ImageAssetSource;
  /** Counts the user's tool requests against the request limit (#332). Absent: no limit. */
  limiter?: RequestLimiter;
  /** The previous versions kept before each batch (#336). Absent: nothing is kept and undo says so. */
  snapshots?: UndoSnapshots;
  /** The public address of the Neuro web app (origin), for links that open a project (#335). Absent: no links. */
  appUrl?: string;
  /** Reads one image of a cloud project for the preview screenshot (#335). Absent: images are left out of it. */
  images?: PreviewImageSource;
}

export type McpToolModule = (server: McpServer, scope: McpScope) => void;

export const DEFAULT_TOOL_MODULES: readonly McpToolModule[] = [registerProjectTools, registerCanvasTools, registerUndoTools, registerPreviewTools];

export const MCP_SERVER_NAME = 'creative-neuro';

export function createNeuroMcpServer(scope: McpScope, modules: readonly McpToolModule[] = DEFAULT_TOOL_MODULES): McpServer {
  const server = new McpServer(
    { name: MCP_SERVER_NAME, version: '0.1.0' },
    {
      instructions:
        'Creative-Neuro is a visual thinking tool. These tools work on the signed-in user\'s cloud projects only: ' +
        'start with list_projects to find a project and its pages, then draw with the canvas tools (read_canvas first to see what is there).',
    },
  );
  for (const register of modules) register(server, scope);
  return server;
}
