/**
 * Canvas Tools - arranging Page objects: move_objects, align_objects, set_z_order, auto_layout_page
 * Path: src/canvasTools/tools/layout.ts
 *
 * Every tool goes through the same store actions as the manual controls (Floating Action Bar,
 * Auto Layout pop-out), so results match a manual edit. Named objects that are locked (or inside a
 * locked Frame) reject the call; Auto Layout keeps locked objects in place and lists them.
 */
import type { AlignmentActionType } from '../../engine/geometry/alignmentEngine.ts';
import type { DiagramFloatingLayout, DiagramOrientation, ElkSpacingPreset } from '../../types/index.ts';
import { CanvasToolError, type CanvasTool } from '../types.ts';
import { requirePageObject, requireUnlockedPageObject, withPageGroupMates } from '../pageObjects.ts';
import { findLockReason } from '../lock.ts';
import { movePageObjects, offsetTo } from '../pageMoves.ts';

interface ObjectMove {
  id: string;
  x?: number;
  y?: number;
  dx?: number;
  dy?: number;
  width?: number;
  height?: number;
}

export const moveObjectsTool: CanvasTool<{ objects: ObjectMove[] }> = {
  definition: {
    name: 'move_objects',
    description:
      'Move and/or resize several objects on the current Page in one call. For each object give a new ' +
      'position (x, y in Page coordinates) or an offset (dx, dy), and optionally a new width / height; ' +
      'omitted values keep their current value. A member of a Logical Group brings the rest of its group along ' +
      'by the same offset, as a manual drag does. Like a drag, a moved object over an expanded Frame joins it and one ' +
      'moved outside its Frame leaves it; a resized Frame takes in the objects it then covers and lets go of the others. ' +
      'Rejected (nothing moves) when an object, a Frame containing it, or a Frame it would join is locked.',
    parameters: {
      type: 'object',
      properties: {
        objects: {
          type: 'array',
          description: 'The objects to move or resize.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Id of the object.' },
              x: { type: 'number', description: 'New left edge in Page coordinates (also for objects inside a Frame).' },
              y: { type: 'number', description: 'New top edge in Page coordinates (y grows downward).' },
              dx: { type: 'number', description: 'Move right by this many px (negative: left). Not together with x.' },
              dy: { type: 'number', description: 'Move down by this many px (negative: up). Not together with y.' },
              width: { type: 'number', description: 'New width in px.' },
              height: { type: 'number', description: 'New height in px.' },
            },
            required: ['id'],
          },
        },
      },
      required: ['objects'],
    },
  },
  run: ({ store }, { objects }) => {
    const state = store.getState();
    const seen = new Set<string>();
    for (const move of objects) {
      if (seen.has(move.id)) throw new CanvasToolError(`"${move.id}" is listed more than once`);
      seen.add(move.id);
      if (move.x !== undefined && move.dx !== undefined) throw new CanvasToolError(`give "x" or "dx" for "${move.id}", not both`);
      if (move.y !== undefined && move.dy !== undefined) throw new CanvasToolError(`give "y" or "dy" for "${move.id}", not both`);
      for (const key of ['width', 'height'] as const) {
        const value = move[key];
        if (value !== undefined && value <= 0) throw new CanvasToolError(`"${key}" of "${move.id}" must be greater than 0`);
      }
      const resizes = move.width !== undefined || move.height !== undefined;
      requireUnlockedPageObject(state, move.id, resizes ? 'change' : 'move');
    }

    // x / y are Page coordinates; every offset is worked out before anything moves.
    const moved = movePageObjects(
      store,
      objects.map((move) => {
        const to = offsetTo(state.nodes[move.id], state.nodes, move.x, move.y);
        return {
          id: move.id,
          dx: move.x !== undefined ? to.dx : (move.dx ?? 0),
          dy: move.y !== undefined ? to.dy : (move.dy ?? 0),
          width: move.width,
          height: move.height,
        };
      })
    );
    return { movedIds: moved };
  },
};

/** Tool alignment names → the manual Floating Action Bar actions. */
const ALIGNMENTS = {
  left: 'align-left',
  center: 'align-center-h',
  right: 'align-right',
  top: 'align-top',
  middle: 'align-center-v',
  bottom: 'align-bottom',
  distribute_horizontally: 'distribute-h',
  distribute_vertically: 'distribute-v',
} as const satisfies Record<string, AlignmentActionType>;

type Alignment = keyof typeof ALIGNMENTS;

export const alignObjectsTool: CanvasTool<{ ids: string[]; alignment: Alignment }> = {
  definition: {
    name: 'align_objects',
    description:
      'Align objects on the current Page, or space them evenly, exactly like the manual Align menu. ' +
      'A member of a Logical Group brings its whole group, as selecting it by hand does. ' +
      'left / center / right / top / middle / bottom line the objects up with the edge or centre of their ' +
      'combined bounds (needs at least 2 objects). distribute_horizontally / distribute_vertically keep the ' +
      'outermost two objects in place and make the gaps between all of them equal (needs at least 3). ' +
      'Rejected (nothing moves) when an object, or a Frame containing it, is locked.',
    parameters: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Ids of the objects to align.' },
        alignment: { type: 'string', enum: Object.keys(ALIGNMENTS), description: 'How to align or space them.' },
      },
      required: ['ids', 'alignment'],
    },
  },
  run: ({ store }, { ids, alignment }) => {
    const action = ALIGNMENTS[alignment];
    const state = store.getState();
    for (const id of ids) requirePageObject(state, id);
    const unique = withPageGroupMates(state, ids);
    const minimum = action.startsWith('distribute') ? 3 : 2;
    if (unique.length < minimum) {
      throw new CanvasToolError(`"${alignment}" needs at least ${minimum} different objects (got ${unique.length})`);
    }
    for (const id of unique) requireUnlockedPageObject(state, id, 'move');
    state.alignNodes(unique, action);
    return { alignedIds: unique };
  },
};

const Z_ORDERS = ['front', 'back', 'forward', 'backward'] as const;
type ZOrder = (typeof Z_ORDERS)[number];

export const setZOrderTool: CanvasTool<{ ids: string[]; order: ZOrder }> = {
  definition: {
    name: 'set_z_order',
    description:
      'Change which objects on the current Page are drawn on top (Z-Order), like the manual Z-Order buttons: ' +
      'front = above everything, back = below everything, forward / backward = one step up / down past the ' +
      'next overlapping object in the stack. A member of a Logical Group brings its whole group, as selecting it by hand does. ' +
      'Rejected when an object, or a Frame containing it, is locked.',
    parameters: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Ids of the objects to restack.' },
        order: { type: 'string', enum: Z_ORDERS, description: 'Where to move them in the stack.' },
      },
      required: ['ids', 'order'],
    },
  },
  run: ({ store }, { ids, order }) => {
    if (ids.length === 0) throw new CanvasToolError('"ids" must name at least one object');
    const state = store.getState();
    for (const id of ids) requirePageObject(state, id);
    const unique = withPageGroupMates(state, ids);
    for (const id of unique) requireUnlockedPageObject(state, id, 'change');
    const action = {
      front: state.bringToFront,
      back: state.sendToBack,
      forward: state.bringForward,
      backward: state.sendBackward,
    }[order];
    action(unique);
    return { ids: unique };
  },
};

const DIRECTIONS = ['TB', 'LR', 'BT', 'RL'] as const satisfies readonly DiagramOrientation[];
const SPACINGS = ['compact', 'normal', 'spacious'] as const satisfies readonly ElkSpacingPreset[];
/** scope → the Page's Floating layout setting: are unconnected objects arranged too? */
const SCOPES = { connected: 'leave', all: 'gather' } as const satisfies Record<string, DiagramFloatingLayout>;

interface AutoLayoutPageArgs {
  direction?: DiagramOrientation;
  spacing?: ElkSpacingPreset;
  scope?: keyof typeof SCOPES;
}

export const autoLayoutPageTool: CanvasTool<AutoLayoutPageArgs> = {
  definition: {
    name: 'auto_layout_page',
    description:
      "Run the current Page's Auto Layout, the same as the user pressing Auto: objects are arranged by their " +
      'Connectors without you computing any coordinates. Given options are saved as the Page settings, like ' +
      'changing them in the Auto Layout menu; omitted options keep the Page settings. Locked objects and ' +
      'everything inside a locked Frame stay where they are; the result lists them in keptInPlace with the reason.',
    parameters: {
      type: 'object',
      properties: {
        direction: {
          type: 'string',
          enum: DIRECTIONS,
          description: 'Flow direction: TB top to bottom, LR left to right, BT bottom to top, RL right to left.',
        },
        spacing: { type: 'string', enum: SPACINGS, description: 'Space between objects.' },
        scope: {
          type: 'string',
          enum: Object.keys(SCOPES),
          description: 'connected: arrange only objects linked by Connectors and leave the others in place; all: also gather unconnected objects.',
        },
      },
    },
  },
  run: ({ store }, { direction, spacing, scope }) => {
    const state = store.getState();
    const page = state.pages[state.activePageId];
    if (!page) throw new CanvasToolError('there is no current Page');
    if (direction !== undefined) store.getState().setPageLayoutDirection(direction);
    if (spacing !== undefined) store.getState().setPageLayoutSpacing(spacing);
    if (scope !== undefined) store.getState().setPageFloatingLayout(SCOPES[scope]);
    store.getState().autoLayoutPage();

    const keptInPlace = page.nodeIds.flatMap((id) => {
      const lock = findLockReason({ nodes: state.nodes, id });
      return lock ? [{ id, reason: lock.reason }] : [];
    });
    return { keptInPlace };
  },
};
