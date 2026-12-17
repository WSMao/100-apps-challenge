/** Every limit of the preview screenshot (#335), in one place: they keep one request from overloading the server function. */
export const PREVIEW_LIMITS = {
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
} as const;
