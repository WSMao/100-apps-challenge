import { describe, it, expect } from 'vitest';
import { computeFabClearance, resolveFabPlacement } from '../src/components/canvas/fabClearance.ts';

// Issue #96: the Floating Action Bar must never cover an object's own handles / caption.
describe('computeFabClearance: space the object itself needs beside its box', () => {
  it('a plain Shape / Text / Frame needs no extra clearance', () => {
    for (const type of ['shape', 'text', 'frame', 'diagram']) {
      expect(computeFabClearance({ type, width: 160, height: 60, data: {} })).toEqual({ above: 0, below: 0 });
    }
  });

  it('an Image with a top caption reserves room above for the caption (and none below)', () => {
    const c = computeFabClearance({ type: 'image', width: 200, height: 120, data: { caption: 'Hello', captionPosition: 'top' } });
    expect(c.above).toBeGreaterThanOrEqual(20);
    expect(c.below).toBe(0);
  });

  it('an Image with a bottom caption reserves room below only', () => {
    const c = computeFabClearance({ type: 'image', width: 200, height: 120, data: { caption: 'Hello', captionPosition: 'bottom' } });
    expect(c.above).toBe(0);
    expect(c.below).toBeGreaterThanOrEqual(20);
  });

  it('a long wrapped top caption reserves more room than a short one', () => {
    const short = computeFabClearance({ type: 'image', width: 120, height: 80, data: { caption: 'a', captionPosition: 'top' } });
    const long = computeFabClearance({ type: 'image', width: 120, height: 80, data: { caption: 'word '.repeat(40), captionPosition: 'top' } });
    expect(long.above).toBeGreaterThan(short.above);
  });

  it('an unrotated Line has its rotate handle above the box and nothing below', () => {
    const c = computeFabClearance({ type: 'line', width: 160, height: 32, data: { rotation: 0 } });
    expect(c.above).toBeGreaterThan(0);
    expect(c.below).toBe(0);
  });

  it('a Line rotated 180 degrees has its rotate handle below instead', () => {
    const c = computeFabClearance({ type: 'line', width: 160, height: 32, data: { rotation: 180 } });
    expect(c.above).toBe(0);
    expect(c.below).toBeGreaterThan(0);
  });

  it('a vertical Line has endpoints sticking out above and below its flat box', () => {
    const c = computeFabClearance({ type: 'line', width: 160, height: 32, data: { rotation: 90 } });
    expect(c.above).toBeGreaterThan(50);
    expect(c.below).toBeGreaterThan(50);
  });
});

describe('resolveFabPlacement: one shared side + offset decision', () => {
  it('stays above with no offset when nothing is in the way', () => {
    expect(resolveFabPlacement({ above: 0, below: 0 })).toEqual({ side: 'above', offset: 0 });
  });
  it('flips below when only the top is occupied', () => {
    expect(resolveFabPlacement({ above: 30, below: 0 })).toEqual({ side: 'below', offset: 0 });
  });
  it('stays above when only the bottom is occupied', () => {
    expect(resolveFabPlacement({ above: 0, below: 30 })).toEqual({ side: 'above', offset: 0 });
  });
  it('picks the less occupied side and offsets past it when both are occupied', () => {
    expect(resolveFabPlacement({ above: 80, below: 60 })).toEqual({ side: 'below', offset: 60 });
    expect(resolveFabPlacement({ above: 60, below: 80 })).toEqual({ side: 'above', offset: 60 });
  });
  it('honours a forced below (no viewport room above) and offsets past what is below', () => {
    expect(resolveFabPlacement({ above: 0, below: 30 }, 'below')).toEqual({ side: 'below', offset: 30 });
  });
});
