/**
 * Canvas Tools - create_frame and move_to_frame (Frame membership like a manual drag-in / drag-out)
 * Path: src/canvasTools/tools/frame.ts
 */
import type { NeuroNodeData } from '../../types/index.ts';
import { buildToolCreationPayload } from '../../engine/interaction/interactionCreate.ts';
import { isNodeDescendantOf } from '../../utils/frameContainment.ts';
import { CanvasToolError, type CanvasTool } from '../types.ts';
import { requirePageObject, requireUnlockedPageObject } from '../pageObjects.ts';
import { assertFrameAcceptsObject } from '../lock.ts';
import { refArgument } from '../refs.ts';
import { styleSchema, styleToNodeData, type StyleArgs } from './style.ts';

interface CreateFrameArgs {
  title?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  style?: StyleArgs;
  ref?: string;
}

export const createFrameTool: CanvasTool<CreateFrameArgs> = {
  definition: {
    name: 'create_frame',
    description:
      'Create a Frame (a titled container) on the current Page and return its id. ' +
      'Omitted properties get the same defaults as a Frame placed by hand. Like a Frame placed by hand, ' +
      'it does not take in the objects it is drawn over: use move_to_frame to put objects inside.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Title shown on the Frame.' },
        x: { type: 'number', description: 'Left edge in Page coordinates. Default: 100.' },
        y: { type: 'number', description: 'Top edge in Page coordinates (y grows downward). Default: 100.' },
        width: { type: 'number', description: 'Width in px. Default: 400.' },
        height: { type: 'number', description: 'Height in px. Default: 300.' },
        style: styleSchema,
        ref: refArgument,
      },
    },
  },
  run: ({ store }, args) => {
    const state = store.getState();
    const payload = buildToolCreationPayload(
      'frame',
      { x: args.x ?? 100, y: args.y ?? 100 },
      { isDark: state.themeMode === 'dark' }
    )!;
    if (args.width !== undefined) payload.width = args.width;
    if (args.height !== undefined) payload.height = args.height;
    const data: Partial<NeuroNodeData> = { ...payload.data, ...styleToNodeData(args.style) };
    if (args.title !== undefined) {
      data.label = args.title;
      data.title = args.title;
    }
    return { id: state.addNode({ ...payload, data }) };
  },
};

interface MoveToFrameArgs {
  ids: string[];
  frameId?: string;
}

export const moveToFrameTool: CanvasTool<MoveToFrameArgs> = {
  definition: {
    name: 'move_to_frame',
    description:
      'Put objects on the current Page into a Frame, or take them out of their Frame, with the same result as dragging them in or out. ' +
      'With frameId the objects go directly into that Frame: objects already over it stay where they are, the others are moved inside ' +
      'together (keeping their layout) and the Frame grows when needed. Without frameId they leave their Frame for the Page; ' +
      'objects still over that Frame are moved beside it. ' +
      'Rejected when an object, a Frame containing it, or the target Frame is locked, or when the target Frame is folded.',
    parameters: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Ids of the objects to move.' },
        frameId: { type: 'string', description: 'Id of the Frame to put them in. Omit to take them out onto the Page.' },
      },
      required: ['ids'],
    },
  },
  run: ({ store }, args) => {
    const state = store.getState();
    if (args.ids.length === 0) throw new CanvasToolError('"ids" must name at least one object');
    const ids = [...new Set(args.ids)];
    const objects = ids.map((id) => requireUnlockedPageObject(state, id, 'move'));
    const { frameId } = args;
    if (frameId !== undefined) {
      const frame = requirePageObject(state, frameId);
      if (frame.type !== 'frame') throw new CanvasToolError(`"${frameId}" is not a Frame (it is a ${frame.type})`);
      if (frame.data?.collapsed) throw new CanvasToolError(`Frame "${frameId}" is folded; it must be unfolded to take objects in`);
      for (const id of ids) {
        if (isNodeDescendantOf(frameId, id, state.nodes)) {
          throw new CanvasToolError(`cannot put "${id}" into Frame "${frameId}": that would put a Frame inside itself`);
        }
        assertFrameAcceptsObject({ nodes: state.nodes, id: frameId }, id);
      }
    } else {
      const loose = objects.find((node) => !node.parentId);
      if (loose) throw new CanvasToolError(`"${loose.id}" is not inside a Frame`);
    }
    state.moveNodesToFrame(ids, frameId ?? null);
    return { ids, ...(frameId !== undefined ? { frameId } : {}) };
  },
};
