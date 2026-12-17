/**
 * Canvas Tools - create_text
 * Path: src/canvasTools/tools/createText.ts
 */
import type { NeuroNodeData } from '../../types/index.ts';
import { buildToolCreationPayload } from '../../engine/interaction/interactionCreate.ts';
import type { CanvasTool } from '../types.ts';
import { refArgument } from '../refs.ts';
import { placeFromPayload, positionProperties } from '../placement.ts';
import { styleSchema, styleToNodeData, type StyleArgs } from './style.ts';

interface CreateTextArgs {
  text?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  style?: StyleArgs;
  ref?: string;
}

export const createTextTool: CanvasTool<CreateTextArgs> = {
  definition: {
    name: 'create_text',
    description:
      'Create a Text (free text without a box) on the current Page and return its id. ' +
      'Omitted properties get the same defaults as a Text placed by hand. ' +
      'Created over an expanded Frame, it joins that Frame.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The text.' },
        ...positionProperties,
        width: { type: 'number', description: 'Width in px. Default: 160.' },
        height: { type: 'number', description: 'Height in px. Default: 40.' },
        style: styleSchema,
        ref: refArgument,
      },
    },
  },
  run: (ctx, args) => {
    const state = ctx.store.getState();
    const payload = buildToolCreationPayload('text', { x: 0, y: 0 }, { isDark: state.themeMode === 'dark' })!;
    const data: Partial<NeuroNodeData> = { ...payload.data, ...styleToNodeData(args.style) };
    if (args.text !== undefined) data.label = args.text;
    return { id: placeFromPayload(ctx, args, { ...payload, data }) };
  },
};
