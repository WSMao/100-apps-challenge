/**
 * Canvas Tools - convert_image_to_graphic (replace an Image by the Diagram made from it; #305, spec #253)
 * Path: src/canvasTools/tools/convertImage.ts
 *
 * Recognizing is async and batches are synchronous, so the caller converts first (`runImageConversion`,
 * src/imageToGraphic/) and passes the result as `ExecuteOptions.preparedConversions`; this tool takes the next one,
 * deletes the Image and puts the result on the Page centered on where the Image was, all inside the batch's one
 * Undo step. The manual twin is the "Confirm" button of the preview dialog (`convert-preview-confirm`).
 * A result is a Diagram or a MindMap (`kind`, #307); #311 adds the chat preparer.
 */
import { buildToolCreationPayload } from '../../engine/interaction/interactionCreate.ts';
import { diagramObjectSize, mindMapObjectSize, withFittedMindMapViewport, withFittedViewport } from '../../imageToGraphic/graphicSize.ts';
import type { NeuroNode } from '../../types/index.ts';
import { placeFromPayload } from '../placement.ts';
import { requireUnlockedPageObject } from '../pageObjects.ts';
import { CanvasToolError, type CanvasTool } from '../types.ts';
import { deleteObjectsTool } from './deleteObjects.ts';

export interface ConvertImageArgs {
  id: string;
  /** What to make (#311): read by the chat's preparer before the batch; the batch only places the converted result. */
  target?: 'diagram' | 'mindmap' | 'auto';
}

/** The Image's top-left corner on the Page (an Image inside a Frame stores it relative to the Frame). */
function absolutePosition(nodes: Record<string, NeuroNode>, node: NeuroNode): { x: number; y: number } {
  let x = node.position.x;
  let y = node.position.y;
  for (let parent = node.parentId ? nodes[node.parentId] : undefined, hops = 0; parent && hops < 50; parent = parent.parentId ? nodes[parent.parentId] : undefined, hops++) {
    x += parent.position.x;
    y += parent.position.y;
  }
  return { x, y };
}

export const convertImageTool: CanvasTool<ConvertImageArgs> = {
  definition: {
    name: 'convert_image_to_graphic',
    description:
      'Replace an Image on the current Page by the Diagram or MindMap recognized from its picture, centered on where the Image was. ' +
      'The picture is converted before the batch; the Image is deleted (Undo brings it back). ' +
      'Rejected when the Image or a Frame containing it is locked, or when it was not converted.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Id of the Image to replace.' },
        target: {
          type: 'string',
          enum: ['diagram', 'mindmap', 'auto'],
          description: 'What to make: a Diagram (flowchart), a MindMap, or auto (default) to follow what the picture shows.',
        },
      },
      required: ['id'],
    },
  },
  run: (ctx, args) => {
    const state = ctx.store.getState();
    const image = requireUnlockedPageObject(state, args.id, 'delete');
    if (image.type !== 'image') throw new CanvasToolError(`"${args.id}" is not an Image`);
    const prepared = ctx.preparedConversions.shift();
    if (!prepared) throw new CanvasToolError('images cannot be converted here');
    if (!prepared.ok) throw new CanvasToolError(prepared.error);

    const origin = absolutePosition(state.nodes, image);
    const center = { x: origin.x + (image.width ?? 0) / 2, y: origin.y + (image.height ?? 0) / 2 };

    const isDark = state.themeMode === 'dark';
    const at = (size: { width: number; height: number }) => ({ x: Math.round(center.x - size.width / 2), y: Math.round(center.y - size.height / 2), ...size });
    let newId: string;
    if (prepared.kind === 'mindmap') {
      const size = mindMapObjectSize(prepared.document);
      const payload = buildToolCreationPayload('mindmap', { x: 0, y: 0 }, { isDark })!;
      newId = placeFromPayload(ctx, at(size), { ...payload, data: { ...payload.data, ...prepared.nodeData, mindmap: withFittedMindMapViewport(prepared.document, size) } });
    } else {
      const size = diagramObjectSize(prepared.document);
      const document = withFittedViewport(prepared.document, size);
      const payload = buildToolCreationPayload('diagram', { x: 0, y: 0 }, { isDark })!;
      newId = placeFromPayload(ctx, at(size), {
        ...payload,
        data: { ...payload.data, ...prepared.nodeData, diagram: document, mermaidCode: document.mermaidCode, diagramOrientation: document.diagramOrientation },
      });
    }
    deleteObjectsTool.run(ctx, { ids: [args.id] });
    return { id: newId, deletedId: args.id, kind: prepared.kind };
  },
};
