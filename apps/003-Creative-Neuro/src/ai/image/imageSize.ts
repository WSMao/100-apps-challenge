/**
 * The pixel size written in a PNG, JPEG, GIF or WebP header, from base64 (#292).
 * Path: src/ai/image/imageSize.ts
 *
 * Read from the bytes rather than by decoding the image, so it also works outside a browser (tests).
 */

/** Enough of the file for any header we read (JPEG metadata can come before the frame header); a multiple of 4. */
const HEAD_BASE64_CHARS = 4 * 64 * 1024;

export function imageSizeFromBase64(base64: string): { width: number; height: number } | undefined {
  try {
    const binary = atob(base64.length > HEAD_BASE64_CHARS ? base64.slice(0, HEAD_BASE64_CHARS) : base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return imageSizeFromBytes(bytes);
  } catch {
    return undefined;
  }
}

export function imageSizeFromBytes(bytes: Uint8Array): { width: number; height: number } | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const at = (i: number) => (i < bytes.length ? bytes[i] : -1);
  const valid = (size: { width: number; height: number }) => (size.width > 0 && size.height > 0 ? size : undefined);

  // PNG: signature, then IHDR with width and height (big-endian).
  if (bytes.length >= 24 && at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) {
    return valid({ width: view.getUint32(16), height: view.getUint32(20) });
  }
  // GIF: "GIF8", then width and height (little-endian).
  if (bytes.length >= 10 && at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x38) {
    return valid({ width: view.getUint16(6, true), height: view.getUint16(8, true) });
  }
  // JPEG: walk the segments to the first frame header (SOF0–SOF15, except DHT/JPG/DAC).
  if (at(0) === 0xff && at(1) === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (at(i) !== 0xff) return undefined;
      const marker = at(i + 1);
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      const length = view.getUint16(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return valid({ width: view.getUint16(i + 7), height: view.getUint16(i + 5) });
      }
      i += 2 + length;
    }
    return undefined;
  }
  // WebP: "RIFF....WEBP", then a VP8 / VP8L / VP8X chunk.
  if (bytes.length >= 30 && at(0) === 0x52 && at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50) {
    const chunk = String.fromCharCode(at(12), at(13), at(14), at(15));
    if (chunk === 'VP8 ') return valid({ width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff });
    if (chunk === 'VP8L') {
      const bits = view.getUint32(21, true);
      return valid({ width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 });
    }
    if (chunk === 'VP8X') {
      const w = at(24) | (at(25) << 8) | (at(26) << 16);
      const h = at(27) | (at(28) << 8) | (at(29) << 16);
      return valid({ width: w + 1, height: h + 1 });
    }
  }
  return undefined;
}
