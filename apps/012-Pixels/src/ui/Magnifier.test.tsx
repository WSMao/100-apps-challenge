import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { image } from '../test/fakePixels';
import { Magnifier, neighbourhood } from './Magnifier';

afterEach(cleanup);

/** Each pixel's red is its x and green its y. */
function coordinates(width: number, height: number) {
  const source = image(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) source.data.set([x, y, 0, 255], (y * width + x) * 4);
  }
  return source;
}

describe('neighbourhood', () => {
  it('cuts the pixels around the given one, which ends up in the middle', () => {
    const patch = neighbourhood(coordinates(10, 8), { x: 4, y: 3 }, 1);

    expect(patch).toMatchObject({ width: 3, height: 3 });
    expect([...patch.data.slice(0, 4)]).toEqual([3, 2, 0, 255]);
    expect([...patch.data.slice(4 * 4, 4 * 4 + 4)]).toEqual([4, 3, 0, 255]);
  });

  it('leaves transparent what lies outside the image', () => {
    const patch = neighbourhood(coordinates(10, 8), { x: 0, y: 8 }, 1);

    expect([...patch.data.slice(0, 4)]).toEqual([0, 0, 0, 0]);
    expect([...patch.data.slice(1 * 4, 1 * 4 + 4)]).toEqual([0, 7, 0, 255]);
  });
});

describe('Magnifier', () => {
  it('shows the image pixel coordinate it is centred on', () => {
    render(<Magnifier image={coordinates(10, 8)} pixel={{ x: 4, y: 3 }} />);

    expect(screen.getByText('4, 3')).toBeDefined();
  });
});
