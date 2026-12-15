/**
 * Canvas Tools - read_canvas
 * Path: src/canvasTools/tools/readCanvas.ts
 *
 * The read entry point for a model; `readCanvas` (../read.ts) does the work and defines the format.
 */
import type { CanvasTool } from '../types.ts';
import { readCanvas, type ReadScope } from '../read.ts';

export const readCanvasTool: CanvasTool<ReadScope> = {
  definition: {
    name: 'read_canvas',
    description:
      'Read a compact summary of the current Page: each object (type, id, text, x/y/width/height in Page ' +
      'coordinates, Style, locked), each Connector (sourceId, targetId, label), Logical Groups, which Frame ' +
      'each object is in (frameId) and whether a Frame is folded, and what the user has selected. ' +
      'A Diagram or MindMap is listed as one object; give diagramId to read a Diagram\'s inside (its objects in ' +
      'the Diagram\'s own coordinates, Connectors and Logical Groups), or mindmapId to read a MindMap\'s topic tree ' +
      '(each topic\'s id, text and children in order, the central topic first, then Floating Nodes), ' +
      'its Summaries (the sibling topics covered and the Summary topic) and Boundaries (the sibling topics and title). ' +
      'Without arguments the whole Page is read. ' +
      'Reading changes nothing.',
    parameters: {
      type: 'object',
      properties: {
        ids: {
          type: 'array',
          items: { type: 'string' },
          description: 'Read only these objects or Connectors, plus the Connectors attached to those objects.',
        },
        selectedOnly: {
          type: 'boolean',
          description: 'Read only what the user has selected, plus the Connectors attached to it.',
        },
        diagramId: {
          type: 'string',
          description: 'Read only this Diagram: its object plus its inside (in `diagram`).',
        },
        mindmapId: {
          type: 'string',
          description: 'Read only this MindMap: its object plus its topic tree (in `mindmap`).',
        },
      },
    },
  },
  run: ({ store }, args) => readCanvas(store, args) as unknown as Record<string, unknown>,
};
