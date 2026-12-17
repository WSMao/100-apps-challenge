/**
 * #335 — the server's SVG-to-PNG step (resvg with the bundled font). It runs the real renderer: what matters is that text,
 * Traditional Chinese included, is really drawn, since a renderer without fonts silently draws nothing.
 */
import { describe, expect, it } from 'vitest';
import { renderSvgToPng } from '../server/svgToPng';
import { PREVIEW_LIMITS } from '../server/mcpPreviewLimits';
import { countPixels, decodePng } from './helpers/png';

const svgOf = (inner: string, w = 300, h = 100) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#ffffff"/>${inner}</svg>`;
const text = (value: string) => `<text x="10" y="60" font-family="Inter, system-ui, sans-serif" font-size="40" fill="#000000">${value}</text>`;
const ink = (svg: string) => countPixels(decodePng(renderSvgToPng(svg)), [0, 0, 0], 60);

describe('renderSvgToPng', () => {
  it('draws text in Latin and in Traditional Chinese', () => {
    expect(ink(svgOf(''))).toBe(0);
    expect(ink(svgOf(text('Hello')))).toBeGreaterThan(100);
    expect(ink(svgOf(text('流程圖開始')))).toBeGreaterThan(300);
  });

  it('keeps the shape of the picture and never makes the long side longer than the limit', () => {
    const { width, height } = decodePng(renderSvgToPng(svgOf('', 6000, 3000)));
    expect(width).toBe(PREVIEW_LIMITS.longSide);
    expect(height).toBe(PREVIEW_LIMITS.longSide / 2);
  });

  it('draws a small picture at twice its size at most', () => {
    expect(decodePng(renderSvgToPng(svgOf('', 300, 100))).width).toBe(600);
  });
});
