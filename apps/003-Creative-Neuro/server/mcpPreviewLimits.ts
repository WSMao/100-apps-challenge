/** Every limit of the preview screenshot (#335), in one place: they keep one request from overloading the server function. */
export const PREVIEW_LIMITS: PreviewLimits = {
  /** The long side of the PNG, in pixels. */
  longSide: 1600,
  /** A small page is drawn at most this many times its size. */
  maxScale: 2,
  /** One cloud image above this many bytes is left out of the screenshot. */
  maxImageBytes: 4 * 1024 * 1024,
  /** All cloud images of one screenshot together; further images are left out. */
  maxTotalImageBytes: 12 * 1024 * 1024,
  /** At most this many different cloud images in one screenshot. */
  maxImages: 40,
  /** One cloud image above this many decoded pixels (width x height, read from its header) is left out: a small file can decode to a huge bitmap. */
  maxImagePixels: 16_000_000,
  /** The decoded pixels of all cloud images of one screenshot together; further images are left out. */
  maxTotalImagePixels: 48_000_000,
  /** A Page (or the chosen objects) with more objects than this is refused: choose fewer objects. */
  maxObjects: 2000,
  /** The generated SVG, not counting the inlined images, above this many characters is refused. */
  maxSvgBytes: 6 * 1024 * 1024,
};

export interface PreviewLimits {
  longSide: number;
  maxScale: number;
  maxImageBytes: number;
  maxTotalImageBytes: number;
  maxImages: number;
  maxImagePixels: number;
  maxTotalImagePixels: number;
  maxObjects: number;
  maxSvgBytes: number;
}
