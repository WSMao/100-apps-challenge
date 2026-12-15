/**
 * Canvas Tools - create_text
 * Path: src/canvasTools/tools/createText.ts
 */
import type { NeuroNodeData } from '../../types/index.ts';
import { buildToolCreationPayload } from '../../engine/interaction/interactionCreate.ts';
import type { CanvasTool } from '../types.ts';
import { refArgument } from '../refs.ts';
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
        x: { type: 'number', description: 'Left edge in Page coordinates. Default: 100.' },
        y: { type: 'number', description: 'Top edge in Page coordinates (y grows downward). Default: 100.' },
        width: { type: 'number', description: 'Width in px. Default: 160.' },
        height: { type: 'number', description: 'Height in px. Default: 40.' },
        style: styleSchema,
        ref: refArgument,
      },
    },
  },
  run: ({ store }, args) => {
    const state = store.getState();
    const payload = buildToolCreationPayload(
      'text',
      { x: args.x ?? 100, y: args.y ?? 100 },
      { isDark: state.themeMode === 'dark' }
    )!;
    if (args.width !== undefined) payload.width = args.width;
    if (args.height !== undefined) payload.height = args.height;
    const data: Partial<NeuroNodeData> = { ...payload.data, ...styleToNodeData(args.style) };
    if (args.text !== undefined) data.label = args.text;
    return { id: state.addNode({ ...payload, data }) };
  },
};
