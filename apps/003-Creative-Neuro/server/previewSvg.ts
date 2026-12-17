/**
 * The SVG of one Page (or some of its objects) for the preview screenshot (#335). It loads the project into its own Project
 * Store, takes the Page's objects, puts the project's cloud images into them as data URLs (the exporter only draws an image
 * that has a `src`, and the renderer cannot fetch anything) and calls the app's own exporter with that store's state, so
 * the screenshot looks like the export in the app. The global store is never read.
 */
import type { NeuroNode, NeuroEdge } from '../src/types/index.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';
import { exportCanvasAsSvg } from '../src/utils/exportUtils.ts';
import { storeOfRecord } from './mcpCanvasBatch';
import { imageSizeFromBytes } from '../src/ai/image/imageSize.ts';
import { PREVIEW_LIMITS, type PreviewLimits } from './mcpPreviewLimits';

/** An image of a cloud project: its bytes are read only after the size is known to be allowed. */
export type PreviewImageSource = (projectId: string, assetId: string) => Promise<{ mimeType: string; blob: Blob } | null>;

export interface SkippedImage {
  assetId: string;
  reason: 'too-large' | 'too-many-pixels' | 'too-many' | 'missing' | 'unsupported' | 'unreadable';
}

/** Enough of a file for any image header we read (JPEG metadata can come before the frame header). */
const HEADER_BYTES = 64 * 1024;

const DRAWABLE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

export type PreviewSvgResult = { kind: 'ok'; svg: string; skippedImages: SkippedImage[] } | { kind: 'page-not-found' } | { kind: 'too-complex'; reason: 'objects' | 'size' } | { kind: 'objects-not-found'; ids: string[] };

/** Every `{type:'image', data:{assetId}}` without a `src` in `value`, also inside Diagrams and MindMaps. */
function collectImages(value: unknown, into: Array<{ data: Record<string, unknown> }>): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collectImages(item, into);
    return;
  }
  const node = value as { type?: unknown; data?: Record<string, unknown> };
  if (node.type === 'image' && node.data && typeof node.data.assetId === 'string' && !node.data.src) into.push({ data: node.data });
  for (const child of Object.values(value)) collectImages(child, into);
}

export async function buildPreviewSvg(request: {
  record: ProjectRecord;
  pageId: string;
  objectIds?: readonly string[];
  images?: PreviewImageSource;
  /** Default `PREVIEW_LIMITS`; tests pass smaller ones. */
  limits?: PreviewLimits;
}): Promise<PreviewSvgResult> {
  const { record, pageId, objectIds, images, limits = PREVIEW_LIMITS } = request;
  if (!record.pages[pageId]) return { kind: 'page-not-found' };
  const state = storeOfRecord(record).getState();
  const page = state.pages[pageId];

  const onPage = new Set(page.nodeIds);
  const wanted = objectIds ? [...new Set(objectIds)] : [...page.nodeIds];
  const unknown = wanted.filter((id) => !onPage.has(id));
  if (unknown.length > 0) return { kind: 'objects-not-found', ids: unknown };
  if (wanted.length > limits.maxObjects) return { kind: 'too-complex', reason: 'objects' };
  const chosen = new Set(wanted);

  // Copies: the images are put into the copies only, the loaded project is not touched.
  const nodes: Record<string, NeuroNode> = {};
  for (const id of wanted) if (state.nodes[id]) nodes[id] = structuredClone(state.nodes[id]);
  const edges: Record<string, NeuroEdge> = {};
  for (const id of page.edgeIds) {
    const edge = state.edges[id];
    if (edge && chosen.has(edge.source) && chosen.has(edge.target)) edges[id] = structuredClone(edge);
  }

  const skippedImages: SkippedImage[] = [];
  const targets: Array<{ data: Record<string, unknown> }> = [];
  collectImages(Object.values(nodes), targets);
  const byAsset = new Map<string, Array<{ data: Record<string, unknown> }>>();
  for (const target of targets) {
    const assetId = target.data.assetId as string;
    byAsset.set(assetId, [...(byAsset.get(assetId) ?? []), target]);
  }

  let total = 0;
  let totalPixels = 0;
  let count = 0;
  for (const [assetId, owners] of byAsset) {
    const skip = (reason: SkippedImage['reason']) => void skippedImages.push({ assetId, reason });
    if (!images) { skip('missing'); continue; }
    if (count >= limits.maxImages) { skip('too-many'); continue; }
    let found: Awaited<ReturnType<PreviewImageSource>>;
    try {
      found = await images(record.id, assetId);
    } catch {
      skip('unreadable');
      continue;
    }
    if (!found) { skip('missing'); continue; }
    if (!DRAWABLE.has(found.mimeType)) { skip('unsupported'); continue; }
    if (found.blob.size > limits.maxImageBytes || total + found.blob.size > limits.maxTotalImageBytes) { skip('too-large'); continue; }
    // A small file can decode to a huge bitmap: the size in the header is checked before anything decodes it.
    let size: ReturnType<typeof imageSizeFromBytes>;
    try {
      size = imageSizeFromBytes(new Uint8Array(await found.blob.slice(0, HEADER_BYTES).arrayBuffer()));
    } catch {
      skip('unreadable');
      continue;
    }
    if (!size) { skip('unreadable'); continue; }
    const pixels = size.width * size.height;
    if (pixels > limits.maxImagePixels || totalPixels + pixels > limits.maxTotalImagePixels) { skip('too-many-pixels'); continue; }
    let src: string;
    try {
      src = `data:${found.mimeType};base64,${Buffer.from(await found.blob.arrayBuffer()).toString('base64')}`;
    } catch {
      skip('unreadable');
      continue;
    }
    total += found.blob.size;
    totalPixels += pixels;
    count += 1;
    for (const owner of owners) owner.data.src = src;
  }

  const svg = exportCanvasAsSvg({ ...page, nodes, edges }, state);
  // The inlined images are limited above; what is left is the drawing itself.
  if (svg.replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]*/g, '').length > limits.maxSvgBytes) return { kind: 'too-complex', reason: 'size' };
  return { kind: 'ok', svg, skippedImages };
}
