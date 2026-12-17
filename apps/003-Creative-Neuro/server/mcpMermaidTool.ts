/**
 * MCP-only canvas tool (#334): create an editable Diagram from Mermaid text. It is a `CanvasTool` that only the MCP server
 * lists (the built-in AI writes no Mermaid), so it runs in the same batch as every other MCP canvas tool: placement, the
 * Page, the version-checked save, and "any failure undoes the whole batch" all come from `runCanvasBatch`.
 *
 * No second parser: the Diagram is made by `create_diagram` and filled by the Diagram's own Mermaid import (the Mermaid panel's
 * "Sync to Canvas": syntax check, `parseMermaid`, reconciliation), then laid out with the Diagram's Auto Layout, as the
 * built-in AI's Diagrams are.
 */
import { CanvasToolError, type CanvasTool } from '../src/canvasTools/index.ts';
import { createDiagramTool } from '../src/canvasTools/tools/diagram.ts';
import { autoLayoutDiagramTool } from '../src/canvasTools/tools/diagramFrame.ts';

interface Args {
  mermaid: string;
  title?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  ref?: string;
}

export const createDiagramFromMermaidTool: CanvasTool<Args> = {
  definition: {
    name: 'create_diagram_from_mermaid',
    description:
      'Create an editable Diagram on the Page from Mermaid flowchart text (it must start with "flowchart <direction>" or "graph <direction>"; ' +
      'subgraphs become Frames) and return its id. It is the same as importing that Mermaid into a Diagram in Neuro, then running its Auto Layout. ' +
      'Invalid Mermaid is rejected with the line and the problem, and nothing is changed. Leave out x and y to use the default position.',
    parameters: {
      type: 'object',
      properties: {
        mermaid: { type: 'string', description: 'The Mermaid flowchart text.' },
        title: createDiagramTool.definition.parameters.properties.title,
        x: createDiagramTool.definition.parameters.properties.x,
        y: createDiagramTool.definition.parameters.properties.y,
        width: createDiagramTool.definition.parameters.properties.width,
        height: createDiagramTool.definition.parameters.properties.height,
        ref: createDiagramTool.definition.parameters.properties.ref,
      },
      required: ['mermaid'],
    },
  },
  run: (ctx, { mermaid, ...create }) => {
    const { id } = createDiagramTool.run(ctx, create) as { id: string };
    const imported = ctx.store.getState().syncDiagramMermaidToCanvas([id], mermaid);
    if (!imported.ok) throw new CanvasToolError(`Invalid Mermaid: ${imported.error ?? 'it could not be read.'}`);
    autoLayoutDiagramTool.run(ctx, { diagramId: id });
    return { id };
  },
};
