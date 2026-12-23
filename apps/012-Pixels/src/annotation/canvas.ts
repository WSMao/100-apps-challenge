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

export function putPixels(context: CanvasRenderingContext2D, image: PixelImage) {
  const pixels = context.createImageData(image.width, image.height);
  pixels.data.set(image.data);
  context.putImageData(pixels, 0, 0);
}
