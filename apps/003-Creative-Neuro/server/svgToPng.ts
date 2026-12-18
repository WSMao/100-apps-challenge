/**
 * SVG to PNG on the server (#335): `resvg` (native build, runs in a Vercel Node function) with ONE bundled font.
 * A renderer without fonts draws no text at all and the server has no system fonts, so the Noto Sans TC subset in
 * `server/fonts/` (SIL OFL, Latin plus the common Traditional Chinese characters, Regular only) is loaded by path and
 * system fonts are switched off. The exporter writes `font-family="Inter, system-ui, sans-serif"`; the bundled family
 * stands in for all of them. It cannot fetch anything: images must already be inlined as data URLs.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { readSvgSize } from '../src/utils/rasterizeSvg.ts';
import { PREVIEW_LIMITS } from './mcpPreviewLimits';

const FONT_FILE = 'NotoSansTC-Regular-subset.ttf';
const FONT_FAMILY = 'Noto Sans TC';

/** Next to this file when it runs from source; under the project root when a bundler moved it (Vercel keeps `server/fonts`). */
export function findFontFile(): string {
  const candidates: string[] = [];
  try {
    candidates.push(fileURLToPath(new URL(`./fonts/${FONT_FILE}`, import.meta.url)));
  } catch {
    // import.meta.url is not a file URL once bundled
  }
  candidates.push(join(process.cwd(), 'server', 'fonts', FONT_FILE), join(process.cwd(), 'apps', '003-Creative-Neuro', 'server', 'fonts', FONT_FILE));
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error(`The preview font ${FONT_FILE} was not found (looked in: ${candidates.join(', ')}).`);
  return found;
}

/** The PNG of `svg`: its long side is at most `PREVIEW_LIMITS.longSide` pixels and a small picture is enlarged at most `maxScale` times. */
export function renderSvgToPng(svg: string): Uint8Array {
  const size = readSvgSize(svg) ?? { width: 1000, height: 750 };
  const scale = Math.min(PREVIEW_LIMITS.maxScale, PREVIEW_LIMITS.longSide / Math.max(size.width, size.height));
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: Math.max(1, Math.round(size.width * scale)) },
    font: {
      loadSystemFonts: false,
      fontFiles: [findFontFile()],
      defaultFontFamily: FONT_FAMILY,
      sansSerifFamily: FONT_FAMILY,
      serifFamily: FONT_FAMILY,
      monospaceFamily: FONT_FAMILY,
    },
  });
  return resvg.render().asPng();
}
