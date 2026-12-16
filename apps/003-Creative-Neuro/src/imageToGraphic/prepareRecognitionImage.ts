/**
 * Makes a stored picture acceptable to the recognizer (#309, spec #253). UI-free; the DOM part is injected.
 * Path: src/imageToGraphic/prepareRecognitionImage.ts
 *
 * The model reads PNG, JPEG and WebP, not SVG. SVG is drawn to a PNG on this device first; raster pictures go
 * through unchanged, with the mime type their bytes show (a stored label can be wrong: an `.svg` file picked with an
 * empty type is stored as image/png).
 */
import { rasterizeSvgToPng } from '../utils/rasterizeSvg.ts';
import type { ImagePicture } from './convertImage.ts';

/** The SVG could not be turned into a bitmap. The canvas is untouched; the overlay says so. */
export class ImageNotRasterizableError extends Error {
  constructor(message = 'The SVG could not be turned into a bitmap.') {
    super(message);
    this.name = 'ImageNotRasterizableError';
  }
}

export type SvgRasterizer = (svgText: string) => Promise<ImagePicture | null>;

const decodeBase64 = (base64: string, maxBytes?: number): Uint8Array => {
  const clean = maxBytes ? base64.slice(0, Math.ceil(maxBytes / 3) * 4) : base64;
  const bin = atob(clean.slice(0, clean.length - (clean.length % 4)));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

/** The raster type the bytes show, or null when they are not PNG, JPEG or WebP. */
function sniffRaster(head: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (head[0] === 0x89 && ascii(head, 1, 4) === 'PNG') return 'image/png';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const looksLikeSvgText = (text: string) => /^﻿?\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(text);

export async function prepareRecognitionImage(
  picture: ImagePicture,
  deps: { rasterize?: SvgRasterizer } = {}
): Promise<ImagePicture> {
  let head: Uint8Array;
  try {
    head = decodeBase64(picture.base64, 600);
  } catch {
    return picture;
  }
  const raster = sniffRaster(head);
  if (raster) return raster === picture.mimeType ? picture : { mimeType: raster, base64: picture.base64 };

  const declaredSvg = picture.mimeType === 'image/svg+xml';
  const isSvg = declaredSvg || looksLikeSvgText(new TextDecoder().decode(head));
  if (!isSvg) return picture;

  const rasterize = deps.rasterize ?? (async (svg: string) => rasterizeSvgToPng(svg));
  let out: ImagePicture | null = null;
  try {
    const svgText = new TextDecoder().decode(decodeBase64(picture.base64));
    out = await rasterize(svgText);
  } catch {
    out = null;
  }
  if (!out || !out.base64) throw new ImageNotRasterizableError();
  return out;
}
