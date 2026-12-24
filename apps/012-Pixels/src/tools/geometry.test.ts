import { describe, expect, it } from 'vitest';
import { angleBetween, labelPosition, measureSpan, snapAngle } from './geometry';

const viewport = { width: 1000, height: 800 };
const retina = { width: 2000, height: 1600 };

describe('measureSpan', () => {
  it('reports length, width and height in image pixels', () => {
    const span = measureSpan({ x: 10, y: 10 }, { x: 40, y: 50 }, viewport, retina);

    expect(span).toMatchObject({ length: 100, width: 60, height: 80 });
  });
});

describe('angleBetween', () => {
  const vertex = { x: 100, y: 100 };

  it('gives the angle between two arms from a shared vertex', () => {
    expect(angleBetween(vertex, { x: 200, y: 100 }, { x: 100, y: 20 })).toBeCloseTo(90);
    expect(angleBetween(vertex, { x: 200, y: 100 }, { x: 150, y: 150 })).toBeCloseTo(45);
  });

  it('takes the smaller side when the arms straddle the 180 degree seam', () => {
    expect(angleBetween(vertex, { x: 0, y: 0 }, { x: 0, y: 200 })).toBeCloseTo(90);
  });
});

describe('snapAngle', () => {
  it('locks an endpoint to the nearest 45 degrees, keeping its distance', () => {
    const snapped = snapAngle({ x: 0, y: 0 }, { x: 100, y: 4 });

    expect(snapped.x).toBeCloseTo(Math.hypot(100, 4));
    expect(snapped.y).toBeCloseTo(0);
  });
});

describe('labelPosition', () => {
  const screen = { width: 1000, height: 800 };

  it('sits below and right of its anchor', () => {
    expect(labelPosition({ x: 100, y: 100 }, screen)).toEqual({ left: 116, top: 116 });
  });

  it('flips to the other side rather than run off the screen', () => {
    expect(labelPosition({ x: 990, y: 790 }, screen)).toEqual({ right: 26, bottom: 26 });
  });
});
