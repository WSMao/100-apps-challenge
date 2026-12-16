/**
 * Draws SVG text onto a white canvas and returns it as PNG (#309, spec #253). Browser only (needs `Image` and a canvas).
 * Path: src/utils/rasterizeSvg.ts
 *
 * Returns null when the SVG cannot be drawn (broken markup, no DOM, empty size). Never throws.
 */

/** The long side of the bitmap we send to the model, in pixels. */
export const RASTER_LONG_SIDE = 1600;

const FALLBACK_SIZE = { width: 1000, height: 750 };

/** Pixel size the SVG declares: `width`/`height` on the root, else its `viewBox`, else null. Exported for tests. */
export function readSvgSize(svgText: string): { width: number; height: number } | null {
  const root = svgText.match(/<svg\b[^>]*>/i)?.[0] ?? '';
  const num = (name: string): number | null => {
    const m = root.match(new RegExp(`\\s${name}\\s*=\\s*["']\\s*([0-9.]+)\\s*(px)?\\s*["']`, 'i'));
    const v = m ? Number(m[1]) : NaN;
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  const w = num('width');
  const h = num('height');
  if (w && h) return { width: w, height: h };
  const vb = root.match(/viewBox\s*=\s*["']\s*[-0-9.e]+[\s,]+[-0-9.e]+[\s,]+([0-9.e]+)[\s,]+([0-9.e]+)\s*["']/i);
  if (vb && Number(vb[1]) > 0 && Number(vb[2]) > 0) {
    const vw = Number(vb[1]);
    const vh = Number(vb[2]);
    if (w) return { width: w, height: (w * vh) / vw };
    if (h) return { width: (h * vw) / vh, height: h };
    return { width: vw, height: vh };
  }
  return null;
}

/** Output size: the long side is `RASTER_LONG_SIDE`, the shape is kept. Exported for tests. */
export function fitRasterSize(size: { width: number; height: number }, longSide = RASTER_LONG_SIDE): { width: number; height: number } {
  const scale = longSide / Math.max(size.width, size.height);
  return { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
}

export async function rasterizeSvgToPng(svgText: string): Promise<{ mimeType: 'image/png'; base64: string } | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => resolve(null);
      el.src = url;
    });
    if (!img) return null;
    const declared = readSvgSize(svgText);
    const natural = img.naturalWidth > 0 && img.naturalHeight > 0 ? { width: img.naturalWidth, height: img.naturalHeight } : null;
    const { width, height } = fitRasterSize(declared ?? natural ?? FALLBACK_SIZE);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    // A transparent background turns black or vanishes for the model; paint white first.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/png');
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    return base64 ? { mimeType: 'image/png', base64 } : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
