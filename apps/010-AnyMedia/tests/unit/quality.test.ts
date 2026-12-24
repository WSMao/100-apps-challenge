import { describe, expect, it } from 'vitest';
import { preferredHeight } from '../../shared/quality.ts';

const offering = (...heights: number[]) => heights.map((height) => ({ height }));

describe('the quality chosen for a video before the person picks one', () => {
  it.each([
    ['the default itself', offering(2160, 1080, 720), 1080, 1080],
    ['the best below it', offering(720, 480), 1080, 720],
    ['the closest above when there is nothing lower', offering(2160, 1440), 1080, 1440],
    ['the highest when that is the default', offering(2160, 1080), null, null],
    ['the highest when the site does not say', [], 1080, null],
  ])('is %s', (_, qualities, limit, expected) => expect(preferredHeight(qualities, limit)).toBe(expected));
});
