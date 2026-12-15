/**
 * Canvas Tools - update_object
 * Path: src/canvasTools/tools/updateObject.ts
 */
import type { NeuroNodeData, ShapeType } from '../../types/index.ts';
import { resolveAbsoluteNodePos } from '../../utils/frameContainment.ts';
import { CanvasToolError, type CanvasTool, type CanvasToolStore } from '../types.ts';
import { requireUnlockedPageObject } from '../pageObjects.ts';
import { assertFrameAcceptsObject } from '../lock.ts';
import { SHAPE_TYPES } from './createShape.ts';
import { styleSchema, styleToNodeData, type StyleArgs } from './style.ts';

/**
 * A move ends like a manual drag: the object joins the Frame it now lies over, or leaves its Frame.
 * Joining a locked Frame is rejected (the batch then rolls the move back).
 */
function dropLikeADrag(store: CanvasToolStore, id: string, previousParentId: string | undefined): void {
  store.getState().dropNodesIntoFrames([id]);
  const { nodes } = store.getState();
  const parentId = nodes[id]?.parentId;
  if (parentId && parentId !== previousParentId) assertFrameAcceptsObject({ nodes, id: parentId }, id);
}

interface UpdateObjectArgs {
  id: string;
  text?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  shape?: ShapeType;
  style?: StyleArgs;
  locked?: boolean;
}

export const updateObjectTool: CanvasTool<UpdateObjectArgs> = {
  definition: {
    name: 'update_object',
    description:
      'Change an object on the current Page by id: its text, position, size, Style or Shape outline. ' +
      'Only the given properties change; everything else keeps its value. ' +
      'Moving an object works like dragging it: over an expanded Frame it joins that Frame, outside its Frame it leaves it. ' +
      'Resizing a Frame takes in the objects it then covers and lets go of those it no longer covers. ' +
      'Rejected when the object or a Frame containing it is locked.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Id of the object to change.' },
        text: { type: 'string', description: 'New text (the title of a Frame).' },
        x: { type: 'number', description: 'New left edge in Page coordinates (also for objects inside a Frame).' },
        y: { type: 'number', description: 'New top edge in Page coordinates (y grows downward).' },
        width: { type: 'number', description: 'New width in px.' },
        height: { type: 'number', description: 'New height in px.' },
        shape: { type: 'string', enum: SHAPE_TYPES, description: 'New outline. Shapes only.' },
        style: { ...styleSchema, description: 'Style fields to change. Omitted fields keep their values.' },
        locked: {
          type: 'boolean',
          description: 'true locks the object (Lock). Only the user can unlock: a locked object cannot be changed by tools.',
        },
      },
      required: ['id'],
    },
  },
  run: ({ store }, args) => {
    const state = store.getState();
    const onlyMoves = Object.keys(args).every((key) => key === 'id' || key === 'x' || key === 'y');
    const node = requireUnlockedPageObject(state, args.id, onlyMoves ? 'move' : 'change');
    if (args.shape !== undefined && node.type !== 'shape') {
      throw new CanvasToolError(`only a Shape has an outline; "${args.id}" is a ${node.type}`);
    }
    for (const key of ['width', 'height'] as const) {
      const value = args[key];
      if (value !== undefined && value <= 0) throw new CanvasToolError(`"${key}" must be greater than 0`);
    }

    const patch: Partial<NeuroNodeData> = styleToNodeData(args.style);
    if (args.text !== undefined) {
      patch.label = args.text;
      if (node.type === 'frame') patch.title = args.text;
    }
    if (args.shape !== undefined) patch.shapeType = args.shape;
    if (Object.keys(patch).length > 0) state.updateNodeData(args.id, patch);

    if (args.x !== undefined || args.y !== undefined || args.width !== undefined || args.height !== undefined) {
      // x / y are Page coordinates; a node inside a Frame stores its position relative to the Frame.
      const absolute = resolveAbsoluteNodePos(node, state.nodes);
      const position =
        args.x !== undefined || args.y !== undefined
          ? {
              x: node.position.x + (args.x ?? absolute.x) - absolute.x,
              y: node.position.y + (args.y ?? absolute.y) - absolute.y,
            }
          : undefined;
      store.getState().setNodeBounds(args.id, { position, width: args.width, height: args.height });
      if (position) dropLikeADrag(store, args.id, node.parentId);
      // A Frame resized by hand takes in what it now covers and lets go of what it no longer covers.
      const resized = args.width !== undefined || args.height !== undefined;
      if (resized && node.type === 'frame') store.getState().captureNodesInFrame(args.id);
    }
    // Last, so the move above is not refused by the store's own Lock guard.
    if (args.locked) store.getState().setNodeLocked(args.id, true);
    return { id: args.id };
  },
};
