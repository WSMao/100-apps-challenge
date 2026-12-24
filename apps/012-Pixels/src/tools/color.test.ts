import { describe, expect, it } from 'vitest';
import { colorFormats, pixelColor } from './color';

describe('colorFormats', () => {
  it.each([
    ['#000000', 'rgb(0, 0, 0)', 'hsl(0, 0%, 0%)'],
    ['#FFFFFF', 'rgb(255, 255, 255)', 'hsl(0, 0%, 100%)'],
    ['#FF0000', 'rgb(255, 0, 0)', 'hsl(0, 100%, 50%)'],
    ['#00FF00', 'rgb(0, 255, 0)', 'hsl(120, 100%, 50%)'],
    ['#0000FF', 'rgb(0, 0, 255)', 'hsl(240, 100%, 50%)'],
    ['#808080', 'rgb(128, 128, 128)', 'hsl(0, 0%, 50%)'],
    ['#336699', 'rgb(51, 102, 153)', 'hsl(210, 50%, 40%)'],
    // The hue wraps round rather than going negative or reaching 360.
    ['#FF0001', 'rgb(255, 0, 1)', 'hsl(0, 100%, 50%)'],
  ])('writes %s as RGB and HSL', (hex, rgb, hsl) => {
    expect(colorFormats(hex)).toEqual({ HEX: hex, RGB: rgb, HSL: hsl });
  });
});

describe('pixelColor', () => {
  const image = {
    width: 2,
    height: 2,
    data: new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 10, 171, 5, 255]),
  };

  it('reads one pixel as HEX', () => {
    expect(pixelColor(image, { x: 1, y: 1 })).toBe('#0AAB05');
  });
});
