import { describe, expect, it } from 'vitest';
import { toImageRect } from './selection';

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
