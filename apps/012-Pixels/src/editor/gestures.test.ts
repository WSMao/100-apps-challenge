import { describe, expect, it } from 'vitest';
import { cropByEdges, edgesAt, lockAxis, snapAngle, square } from './gestures';

const close = (actual: { x: number; y: number }, x: number, y: number) => {
  expect(actual.x).toBeCloseTo(x);
  expect(actual.y).toBeCloseTo(y);
};

describe('snapAngle', () => {
  it('keeps a nearly level line level', () => {
    close(snapAngle({ x: 0, y: 0 }, { x: 100, y: 6 }), Math.hypot(100, 6), 0);
  });

  it('turns onto the nearest 15 degree step', () => {
    const r = Math.hypot(100, 55);
    const at = (degrees: number) => (degrees * Math.PI) / 180;
    // atan2(55, 100) is about 28.8 degrees, nearest step 30.
    close(snapAngle({ x: 0, y: 0 }, { x: 100, y: 55 }), r * Math.cos(at(30)), r * Math.sin(at(30)));
    close(snapAngle({ x: 10, y: 10 }, { x: 10, y: -90 }), 10, -90);
  });
});

describe('square', () => {
  it('makes both sides the longer one, towards where the pointer went', () => {
    expect(square({ x: 10, y: 10 }, { x: 60, y: 30 })).toEqual({ x: 60, y: 60 });
    expect(square({ x: 10, y: 10 }, { x: -5, y: 50 })).toEqual({ x: -30, y: 50 });
  });
});

describe('lockAxis', () => {
  it('keeps only the larger movement', () => {
    expect(lockAxis(30, 4)).toEqual({ dx: 30, dy: 0 });
    expect(lockAxis(-3, -20)).toEqual({ dx: 0, dy: -20 });
  });
});

describe('edgesAt', () => {
  const frame = { left: 0, top: 0, right: 200, bottom: 100 };

  it('finds the edge or corner within reach', () => {
    expect(edgesAt(frame, { x: 3, y: 50 }, 8)).toEqual({ left: true });
    expect(edgesAt(frame, { x: 196, y: 97 }, 8)).toEqual({ right: true, bottom: true });
  });

  it('finds none inside or outside the frame', () => {
    expect(edgesAt(frame, { x: 100, y: 50 }, 8)).toBeNull();
    expect(edgesAt(frame, { x: 260, y: 50 }, 8)).toBeNull();
  });
});

describe('cropByEdges', () => {
  const frame = { left: 0, top: 0, right: 200, bottom: 100 };

  it('moves only the dragged edges', () => {
    expect(cropByEdges(frame, { left: true }, { x: 40, y: 70 })).toEqual({
      from: { x: 40, y: 0 },
      to: { x: 200, y: 100 },
    });
    expect(cropByEdges(frame, { right: true, bottom: true }, { x: 150, y: 60 })).toEqual({
      from: { x: 0, y: 0 },
      to: { x: 150, y: 60 },
    });
  });
});
