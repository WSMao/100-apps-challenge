/**
 * Canvas Tools - the `Style` argument shared by every tool that creates or restyles an object
 * Path: src/canvasTools/tools/style.ts
 */
import type { NeuroNodeData } from '../../types/index.ts';
import type { ToolObjectSchema } from '../schema.ts';

export interface StyleArgs {
  backgroundColor?: string;
  borderColor?: string;
  borderWidth?: number;
  borderStyle?: NeuroNodeData['borderStyle'];
  textColor?: string;
  fontSize?: number;
  fontWeight?: NeuroNodeData['fontWeight'];
  textAlign?: NeuroNodeData['textAlign'];
  verticalAlign?: NeuroNodeData['verticalAlign'];
  opacity?: number;
}

const color = (what: string) => ({ type: 'string' as const, description: `${what} as a CSS color, e.g. #ffffff.` });

export const styleSchema: ToolObjectSchema = {
  type: 'object',
  description: 'Style (visual appearance). Omitted fields keep their defaults.',
  properties: {
    backgroundColor: color('Fill color'),
    borderColor: color('Border color'),
    borderWidth: { type: 'number', description: 'Border width in px.' },
    borderStyle: { type: 'string', enum: ['solid', 'dashed', 'dotted'] },
    textColor: color('Text color'),
    fontSize: { type: 'number', description: 'Font size in px.' },
    fontWeight: { type: 'string', enum: ['normal', 'bold'] },
    textAlign: { type: 'string', enum: ['left', 'center', 'right'], description: 'Horizontal text alignment.' },
    verticalAlign: { type: 'string', enum: ['top', 'middle', 'bottom'], description: 'Vertical text alignment.' },
    opacity: { type: 'number', description: 'Opacity from 0 (invisible) to 1.' },
  },
};

export function styleToNodeData(style: StyleArgs | undefined): Partial<NeuroNodeData> {
  if (!style) return {};
  const { textColor, ...rest } = style;
  return textColor === undefined ? rest : { ...rest, color: textColor };
}
