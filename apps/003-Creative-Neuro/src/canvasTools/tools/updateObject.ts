/**
 * Canvas Tools - update_object
 * Path: src/canvasTools/tools/updateObject.ts
 */
import type { NeuroNodeData, ShapeType } from '../../types/index.ts';
import { CanvasToolError, type CanvasTool } from '../types.ts';
import { requireUnlockedPageObject } from '../pageObjects.ts';
import { movePageObjects, offsetTo } from '../pageMoves.ts';
import { SHAPE_TYPES } from './createShape.ts';
import { styleSchema, styleToNodeData, type StyleArgs } from './style.ts';

interface UpdateObjectArgs {
  id: string;
  text?: string;
  title?: string;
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
      'Change an object on the current Page by id: its text (a Frame: its title), position, size, Style or Shape outline. ' +
      'Only the given properties change; everything else keeps its value. ' +
      'Moving an object works like dragging it: over an expanded Frame it joins that Frame, outside its Frame it leaves it, ' +
      'and the rest of its Logical Group moves along by the same offset. ' +
      'Resizing a Frame takes in the objects it then covers and lets go of those it no longer covers. ' +
      'Rejected when the object or a Frame containing it is locked.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Id of the object to change.' },
        text: { type: 'string', description: 'New text. Not for a Frame: use title.' },
        title: { type: 'string', description: 'New title of a Frame. Frames only.' },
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

    if (args.title !== undefined && node.type !== 'frame') {
      throw new CanvasToolError(`only a Frame has a title; "${args.id}" is a ${node.type}: use "text"`);
    }
    if (args.text !== undefined && node.type === 'frame') {
      throw new CanvasToolError(`"${args.id}" is a Frame: set its name with "title", not "text"`);
    }

    const patch: Partial<NeuroNodeData> = styleToNodeData(args.style);
    if (args.text !== undefined) patch.label = args.text;
    if (args.title !== undefined) Object.assign(patch, { title: args.title, label: args.title });
    if (args.shape !== undefined) patch.shapeType = args.shape;
    if (Object.keys(patch).length > 0) state.updateNodeData(args.id, patch);

    if (args.x !== undefined || args.y !== undefined || args.width !== undefined || args.height !== undefined) {
      // x / y are Page coordinates; the rest of a Logical Group moves along by the same offset.
      const { dx, dy } = offsetTo(node, state.nodes, args.x, args.y);
      // Ends like a drag / resize by hand: Frame membership and a resized Frame's contents follow.
      movePageObjects(store, [{ id: args.id, dx, dy, width: args.width, height: args.height }]);
    }
    // Last, so the move above is not refused by the store's own Lock guard.
    if (args.locked) store.getState().setNodeLocked(args.id, true);
    return { id: args.id };
  },
};
