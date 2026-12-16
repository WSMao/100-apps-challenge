/**
 * Canvas Tools - create_image (an Image of an Asset already in the project)
 * Path: src/canvasTools/tools/createImage.ts
 */
import { defaultLabels } from '../../engine/defaultLabels.ts';
import { fitWithinMaxDimension } from '../../utils/imageImport.ts';
import { CanvasToolError, type CanvasTool } from '../types.ts';
import { refArgument } from '../refs.ts';
import { placeNewObject } from '../placement.ts';

interface CreateImageArgs {
  assetId: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  ref?: string;
}

export const createImageTool: CanvasTool<CreateImageArgs> = {
  definition: {
    name: 'create_image',
    description:
      'Create an Image on the current Page showing an image Asset already in the project, and return its id. ' +
      'Without a size it gets the size an imported image gets. Rejected when the Asset does not exist.',
    parameters: {
      type: 'object',
      properties: {
        assetId: { type: 'string', description: 'Id of an image Asset of the current project.' },
        x: { type: 'number', description: 'Left edge in Page coordinates. Leave out x and y to use a free spot the user can see.' },
        y: { type: 'number', description: 'Top edge in Page coordinates (y grows downward).' },
        width: { type: 'number', description: 'Width in px.' },
        height: { type: 'number', description: 'Height in px.' },
        ref: refArgument,
      },
      required: ['assetId'],
    },
  },
  run: (ctx, args) => {
    const asset = ctx.assets.get(args.assetId);
    if (!asset) throw new CanvasToolError(`no image Asset with id "${args.assetId}" in the current project`);
    const naturalWidth = asset.width ?? 240;
    const naturalHeight = asset.height ?? 180;
    const fitted = fitWithinMaxDimension(naturalWidth, naturalHeight);
    const width = args.width ?? fitted.width;
    const height = args.height ?? fitted.height;
    const id = placeNewObject(ctx, args, { width, height }, (position) => ctx.store.getState().addNode({
      type: 'image',
      position,
      width,
      height,
      locked: false,
      data: {
        label: asset.fileName || defaultLabels().image,
        assetId: args.assetId,
        fileName: asset.fileName,
        naturalWidth,
        naturalHeight,
        objectFit: 'contain',
        locked: false,
      },
    }));
    return { id };
  },
};
