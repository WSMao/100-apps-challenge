import type { PixelImage } from '../ipc/pixels';

/** Where compositing gets its Canvas 2D from: the webview, or whatever a test injects. */
export type CanvasFactory = (width: number, height: number) => CanvasRenderingContext2D;

const webviewCanvas: CanvasFactory = (width, height) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // The pixels are read back after every composite.
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D is not available');
  return context;
};

let factory = webviewCanvas;

export const createContext: CanvasFactory = (width, height) => factory(width, height);

/** Replaces the factory, returning the one it replaces. */
export function useCanvasFactory(next: CanvasFactory): CanvasFactory {
  const previous = factory;
  factory = next;
  return previous;
}

/** Puts `image` with its top left corner at `x`, `y`, replacing what is there. */
export function putPixels(context: CanvasRenderingContext2D, image: PixelImage, x = 0, y = 0) {
  context.putImageData(imageDataOf(context, image), x, y);
}

const wrapped = new WeakMap<PixelImage, ImageData>();

/**
 * The picture's pixels as ImageData, made once per picture: the whiteboard's transparent
 * layer is put on every repaint, and is a whole screen of pixels.
 */
function imageDataOf(context: CanvasRenderingContext2D, image: PixelImage): ImageData {
  let pixels = wrapped.get(image);
  if (!pixels) {
    pixels = context.createImageData(image.width, image.height);
    pixels.data.set(image.data);
    wrapped.set(image, pixels);
  }
  return pixels;
}
