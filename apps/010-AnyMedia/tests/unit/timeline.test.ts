import { describe, expect, it } from 'vitest';
import type { Segment } from '../../shared/clip.ts';
import { cutAt, dropPlace, headOf, held, moved, nextCut, nextSkip, placeAt, segmentsOf, stretched, tailOf, touchedBy, trimmedTo, without } from '../../src/editor/clips.ts';

const list = (...pairs: [number, number][]): Segment[] => pairs.map(([start, end]) => ({ start, end }));
// 30 seconds, then 38: 68 on the timeline of a 95-second video.
const two = list([10, 40], [52, 90]);

describe('a position on the timeline', () => {
  it('is a time in the video, across what was cut away', () => {
    expect(placeAt(5, two)).toMatchObject({ index: 0, source: 15 });
    expect(placeAt(30, two)).toMatchObject({ index: 1, into: 0, source: 52 });
    expect(placeAt(999, two)).toMatchObject({ index: 1, source: 90 });
  });

  it('stays on the timeline', () => {
    expect(held(-3, two)).toBe(0);
    expect(held(100, two)).toBeCloseTo(67.95);
    expect(held(3, [])).toBe(0);
  });

  it('goes to the cut before or after, the start and the end included', () => {
    expect([nextCut(1, 5, two), nextCut(1, 30, two), nextCut(-1, 30, two), nextCut(-1, 0, two)]).toEqual([30, expect.closeTo(67.95), 0, 0]);
  });
});

describe('cutting', () => {
  it.each([
    ['left', list([15, 40], [52, 90]), 0],
    ['right', list([10, 15], [52, 90]), 5],
    ['split', list([10, 15], [15, 40], [52, 90]), 5],
    ['drop', list([52, 90]), 0],
  ] as const)('%s: what follows closes up', (kind, clips, x) => {
    expect(cutAt(kind, 5, two)).toMatchObject({ clips, x });
  });

  it('refuses to cut at an edge, or to delete the last clip', () => {
    expect(cutAt('left', 30, two)).toEqual({ problem: '已經在這一段的開頭了。' });
    expect(cutAt('split', 29.98, two)).toEqual({ problem: '已經在這一段的結尾了。' });
    expect(cutAt('drop', 0, list([0, 5]))).toEqual({ problem: '至少要留下一段。' });
  });
});

describe('dragging', () => {
  it('swaps once the leading edge is past the middle of the neighbour', () => {
    expect(dropPlace([0], 18, two)).toBe(0);
    expect(dropPlace([0], 20, two)).toBe(1);
    expect(dropPlace([1], 16, two)).toBe(1);
    expect(dropPlace([1], 14, two)).toBe(0);
    expect(moved([0], 1, two)).toEqual(list([52, 90], [10, 40]));
  });

  it('moves an edge as far as the next kept part, and leaves something', () => {
    expect(stretched(0, 'end', 50, two, 95)).toEqual(list([10, 52], [52, 90]));
    expect(stretched(1, 'start', -50, two, 95)).toEqual(list([10, 40], [40, 90]));
    expect(stretched(1, 'end', 50, two, 95)).toEqual(list([10, 40], [52, 95]));
    expect(stretched(0, 'start', 50, two, 95)).toEqual(list([39.5, 40], [52, 90]));
  });
});

describe('taking seconds off the start and the end', () => {
  it('says what is off already', () => {
    expect([headOf(two), tailOf(two, 95)]).toEqual([10, 5]);
  });

  it('takes more off, dropping clips that are gone, or gives some back', () => {
    expect(trimmedTo('head', '3', two, 95)).toEqual({ clips: list([3, 40], [52, 90]) });
    expect(trimmedTo('head', '60', two, 95)).toEqual({ clips: list([60, 90]) });
    expect(trimmedTo('tail', '60', two, 95)).toEqual({ clips: list([10, 35]) });
    expect(trimmedTo('tail', '', two, 95)).toEqual({ clips: list([10, 40], [52, 95]) });
  });

  it('refuses what is no number or leaves nothing', () => {
    expect(trimmedTo('head', 'x', two, 95)).toEqual({ problem: '請輸入秒數，例如 10 或 2.5。' });
    expect(trimmedTo('head', '95', two, 95)).toEqual({ problem: '去掉的秒數超過影片長度。' });
    expect(trimmedTo('tail', '200', two, 95)).toEqual({ problem: '去掉的秒數超過影片長度。' });
  });
});

describe('what is downloaded', () => {
  it('is the whole video while nothing is cut away', () => {
    expect(segmentsOf(list([0, 95]), 95, 'merged')).toEqual([]);
    expect(segmentsOf(list([0, 20], [20, 95]), 95, 'merged')).toEqual([]);
  });

  it('is every clip when each becomes a file', () => {
    expect(segmentsOf(list([0, 20], [20, 95]), 95, 'separate')).toEqual(list([0, 20], [20, 95]));
  });

  it('keeps the order chosen, to the millisecond', () => {
    expect(segmentsOf(list([52.00049, 90], [10, 40]), 95, 'merged')).toEqual(list([52, 90], [10, 40]));
  });
});

describe('several clips at once', () => {
  // 10, 20, 10 and 5 seconds long.
  const four = list([0, 10], [20, 40], [50, 60], [70, 75]);

  it('moves them together, in their own order', () => {
    expect(moved([1, 3], 0, four)).toEqual(list([20, 40], [70, 75], [0, 10], [50, 60]));
    expect(moved([0, 1], 2, four)).toEqual(list([50, 60], [70, 75], [0, 10], [20, 40]));
  });

  it('finds their place among the others', () => {
    // Without the first two, the others are at 0–10 and 10–15.
    expect(dropPlace([0, 1], 4, four)).toBe(0);
    expect(dropPlace([0, 1], 6, four)).toBe(1);
    expect(dropPlace([0, 1], 13, four)).toBe(2);
  });

  it('finds the ones a box touches, drawn either way', () => {
    expect(touchedBy(9, 31, four)).toEqual([0, 1, 2]);
    expect(touchedBy(31, 9, four)).toEqual([0, 1, 2]);
    expect(touchedBy(10, 30, four)).toEqual([1]);
    expect(touchedBy(60, 80, four)).toEqual([]);
  });

  it('deletes them, with the position staying on its picture', () => {
    expect(without([0, 2], 35, four)).toMatchObject({ clips: list([20, 40], [70, 75]), x: 20 });
    expect(without([0, 2], 15, four)).toMatchObject({ x: 5 });
    expect(without([0, 1, 2, 3], 0, four)).toEqual({ problem: '至少要留下一段。' });
  });

  it('knows the next place to skip to, past parts that simply play on', () => {
    expect(nextSkip(0, list([0, 10], [10, 20], [30, 40]))).toEqual({ at: 20, to: 30 });
    expect(nextSkip(1, four)).toEqual({ at: 30, to: 50 });
    expect(nextSkip(3, four)).toBeNull();
    expect(nextSkip(0, list([0, 10], [10, 20]))).toBeNull();
  });
});
