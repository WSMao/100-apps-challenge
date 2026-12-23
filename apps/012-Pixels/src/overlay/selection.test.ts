import { describe, expect, it } from 'vitest';
import { toImagePoint, toImageRect } from './selection';

const viewport = { width: 1000, height: 800 };

describe('toImageRect', () => {
  it('scales a drag to the pixels of a 2x capture', () => {
    const rect = toImageRect({ x: 10, y: 20 }, { x: 110, y: 70 }, viewport, { width: 2000, height: 1600 });

    expect(rect).toEqual({ x: 20, y: 40, width: 200, height: 100 });
  });

  it('gives the same rectangle whichever way the drag went, on whole pixels at 1.5x', () => {
    const rect = toImageRect({ x: 101, y: 51 }, { x: 1, y: 1 }, viewport, { width: 1500, height: 1200 });

    expect(rect).toEqual({ x: 2, y: 2, width: 150, height: 75 });
  });
});

describe('toImagePoint', () => {
  it.each([
    [1, { x: 101, y: 51 }],
    [1.5, { x: 152, y: 77 }],
    [2, { x: 202, y: 102 }],
  ])('lands on a whole image pixel at %sx', (scale, expected) => {
    const image = { width: 1000 * scale, height: 800 * scale };

    expect(toImagePoint({ x: 101, y: 51 }, viewport, image)).toEqual(expected);
  });

  it('stays within the capture when the pointer leaves the viewport', () => {
    expect(toImagePoint({ x: -5, y: 900 }, viewport, { width: 1500, height: 1200 })).toEqual({ x: 0, y: 1200 });
  });
});
