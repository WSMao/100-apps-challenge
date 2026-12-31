import type { PixelImage } from '../ipc/pixels';

/**
 * The pixels of a PNG, JPG, GIF (its first frame), WebP or BMP file, decoded by the
 * webview; rejects what it cannot read.
 */
export async function decodeImage(file: Blob): Promise<PixelImage> {
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = bitmap;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas 2D is not available');
    context.drawImage(bitmap, 0, 0);
    return { width, height, data: context.getImageData(0, 0, width, height).data };
  } finally {
    bitmap.close();
  }
}
