/**
 * Canvas Tools - create_shape
 * Path: src/canvasTools/tools/createShape.ts
 */
import type { NeuroNodeData, ShapeType } from '../../types/index.ts';
import { buildToolCreationPayload } from '../../engine/interaction/interactionCreate.ts';
import type { CanvasTool } from '../types.ts';
import { refArgument } from '../refs.ts';
import { placeNewObject } from '../placement.ts';
import { styleSchema, styleToNodeData, type StyleArgs } from './style.ts';

/**
 * The outlines a person can pick by hand (the Toolbar's shape menu and the floating action bar).
 * The tools offer exactly these, so the AI never makes a Shape the person could not make.
 */
export const SHAPE_TYPES = [
  'rectangle',
  'rounded',
  'diamond',
  'circle',
  'cylinder',
  'hexagon',
  'pill',
  'subroutine',
] as const satisfies readonly ShapeType[];

export type ToolShapeType = (typeof SHAPE_TYPES)[number];

/**
 * Older names that still occur in saved projects (Mermaid import, sample data) and draw the same
 * outline as a manual one. Reading reports them under the manual name, which the tools accept back.
 */
const LEGACY_SHAPE_NAMES: Partial<Record<ShapeType, ToolShapeType>> = {
  stadium: 'pill',
  database: 'cylinder',
};

export function toolShapeName(shapeType: ShapeType | undefined): ShapeType | undefined {
  return shapeType === undefined ? undefined : (LEGACY_SHAPE_NAMES[shapeType] ?? shapeType);
}

interface CreateShapeArgs {
  shape?: ToolShapeType;
  text?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  style?: StyleArgs;
  ref?: string;
}

export const createShapeTool: CanvasTool<CreateShapeArgs> = {
  definition: {
    name: 'create_shape',
    description:
      'Create a Shape (a box with text) on the current Page and return its id. ' +
      'Omitted properties get the same defaults as a Shape drawn by hand, including the default text in the user\'s interface language.',
    parameters: {
      type: 'object',
      properties: {
        shape: {
          type: 'string',
          enum: SHAPE_TYPES,
          description: 'Outline of the Shape. Default: rounded.',
        },
        text: { type: 'string', description: 'Text shown inside the Shape.' },
        x: { type: 'number', description: 'Left edge in Page coordinates. Leave out x and y to use a free spot the user can see.' },
        y: { type: 'number', description: 'Top edge in Page coordinates (y grows downward).' },
        width: { type: 'number', description: 'Width in px. Default: 160 (150 for diamond).' },
        height: { type: 'number', description: 'Height in px. Default: 60 (90 for diamond).' },
        style: styleSchema,
        ref: refArgument,
      },
    },
  },
  run: (ctx, args) => {
    const state = ctx.store.getState();
    // The toolbar's payload: a manually created Shape's values for everything not specified.
    const payload = buildToolCreationPayload(
      'shape',
      { x: 0, y: 0 },
      { isDark: state.themeMode === 'dark', shapeType: args.shape }
    )!;
    if (args.width !== undefined) payload.width = args.width;
    if (args.height !== undefined) payload.height = args.height;
    const data: Partial<NeuroNodeData> = { ...payload.data, ...styleToNodeData(args.style) };
    if (args.text !== undefined) data.label = args.text;
    const size = { width: payload.width ?? 160, height: payload.height ?? 60 };
    const id = placeNewObject(ctx, args, size, (position) => state.addNode({ ...payload, position, data }));
    return { id };
  },
};
