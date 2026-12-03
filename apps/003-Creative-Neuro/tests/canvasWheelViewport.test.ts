import { describe, it, expect } from 'vitest';
import {
  computeCanvasWheelViewport,
  createWheelGestureGuard,
  createWheelGestureOwnerTracker,
} from '../src/utils/canvasWheelViewport';

describe('computeCanvasWheelViewport', () => {
  const baseViewport = { x: 100, y: 50, zoom: 1 };

  it('zooms around pointer on Cmd/Ctrl + vertical wheel (and trackpad pinch)', () => {
    const next = computeCanvasWheelViewport(baseViewport, {
      deltaX: 0,
      deltaY: -100,
      shiftKey: false,
      metaKey: true,
      ctrlKey: false,
      pointerX: 300,
      pointerY: 200,
    });

    expect(next).not.toBeNull();
    expect(next!.zoom).toBeGreaterThan(1);
    // Pointer world coordinate should remain stationary
    const worldXBefore = (300 - baseViewport.x) / baseViewport.zoom;
    const worldYBefore = (200 - baseViewport.y) / baseViewport.zoom;
    const worldXAfter = (300 - next!.x) / next!.zoom;
    const worldYAfter = (200 - next!.y) / next!.zoom;
    expect(worldXAfter).toBeCloseTo(worldXBefore, 6);
    expect(worldYAfter).toBeCloseTo(worldYBefore, 6);
  });

  it('amplifies zoom sensitivity for trackpad pinch (ctrlKey without metaKey)', () => {
    const pinchNext = computeCanvasWheelViewport(baseViewport, {
      deltaX: 0,
      deltaY: -10,
      shiftKey: false,
      metaKey: false,
      ctrlKey: true,
      pointerX: 200,
      pointerY: 150,
    });
    const cmdWheelNext = computeCanvasWheelViewport(baseViewport, {
      deltaX: 0,
      deltaY: -10,
      shiftKey: false,
      metaKey: true,
      ctrlKey: false,
      pointerX: 200,
      pointerY: 150,
    });

    expect(pinchNext).not.toBeNull();
    expect(cmdWheelNext).not.toBeNull();
    expect(pinchNext!.zoom).toBeCloseTo(Math.exp(10 * 0.012), 6);
    expect(pinchNext!.zoom).toBeGreaterThan(cmdWheelNext!.zoom);
  });

  it('zooms around pointer on pure side-wheel (deltaX !== 0 && deltaY === 0 without shiftKey)', () => {
    const next = computeCanvasWheelViewport(baseViewport, {
      deltaX: -120,
      deltaY: 0,
      shiftKey: false,
      metaKey: false,
      ctrlKey: false,
      pointerX: 400,
      pointerY: 300,
    });

    expect(next).not.toBeNull();
    expect(next!.zoom).toBeGreaterThan(1);
    const worldXBefore = (400 - baseViewport.x) / baseViewport.zoom;
    const worldXAfter = (400 - next!.x) / next!.zoom;
    expect(worldXAfter).toBeCloseTo(worldXBefore, 6);
  });

  it('clamps zoom to minZoom and maxZoom', () => {
    const zoomedOut = computeCanvasWheelViewport(
      { x: 0, y: 0, zoom: 0.1 },
      {
        deltaX: 1000,
        deltaY: 0,
        shiftKey: false,
        metaKey: false,
        ctrlKey: false,
        pointerX: 0,
        pointerY: 0,
        minZoom: 0.1,
        maxZoom: 2.5,
      }
    );
    expect(zoomedOut!.zoom).toBe(0.1);

    const zoomedIn = computeCanvasWheelViewport(
      { x: 0, y: 0, zoom: 2.5 },
      {
        deltaX: -1000,
        deltaY: 0,
        shiftKey: false,
        metaKey: false,
        ctrlKey: false,
        pointerX: 0,
        pointerY: 0,
        minZoom: 0.1,
        maxZoom: 2.5,
      }
    );
    expect(zoomedIn!.zoom).toBe(2.5);
  });

  it('pans horizontally on Shift + vertical wheel', () => {
    const next = computeCanvasWheelViewport(baseViewport, {
      deltaX: 0,
      deltaY: 100,
      shiftKey: true,
      metaKey: false,
      ctrlKey: false,
      pointerX: 200,
      pointerY: 200,
    });

    expect(next).toEqual({
      x: -300,
      y: 50,
      zoom: 1,
    });
  });

  it('returns null for normal vertical or diagonal scroll so ReactFlow panOnScroll handles it', () => {
    const vertical = computeCanvasWheelViewport(baseViewport, {
      deltaX: 0,
      deltaY: 100,
      shiftKey: false,
      metaKey: false,
      ctrlKey: false,
      pointerX: 200,
      pointerY: 200,
    });
    expect(vertical).toBeNull();

    const diagonal = computeCanvasWheelViewport(baseViewport, {
      deltaX: 20,
      deltaY: 15,
      shiftKey: false,
      metaKey: false,
      ctrlKey: false,
      pointerX: 200,
      pointerY: 200,
    });
    expect(diagonal).toBeNull();
  });

  it('scales line/page deltaMode properly', () => {
    const next = computeCanvasWheelViewport(baseViewport, {
      deltaX: -3,
      deltaY: 0,
      deltaMode: 1,
      shiftKey: false,
      metaKey: false,
      ctrlKey: false,
      pointerX: 200,
      pointerY: 200,
    });
    expect(next).not.toBeNull();
    // -3 * 16 = -48 -> factor = exp(48 * 0.002)
    expect(next!.zoom).toBeCloseTo(Math.exp(48 * 0.002), 6);
  });
});

describe('createWheelGestureGuard', () => {
  it('blocks all wheel zoom while mouse buttons are held (e.g. 2-finger right-drag or 3-finger left-drag)', () => {
    const guard = createWheelGestureGuard();

    const sideWheelDuringRightDrag = guard.evaluate(
      { buttons: 2, deltaX: -50, deltaY: 0, shiftKey: false, metaKey: false, ctrlKey: false },
      1000
    );
    expect(sideWheelDuringRightDrag).toEqual({ allowPinchZoom: false, allowSideWheelZoom: false });

    const pinchDuringLeftDrag = guard.evaluate(
      { buttons: 1, deltaX: 0, deltaY: -20, shiftKey: false, metaKey: false, ctrlKey: true },
      1020
    );
    expect(pinchDuringLeftDrag).toEqual({ allowPinchZoom: false, allowSideWheelZoom: false });
  });

  it('filters micro-pinch jitter under deadzone and activates once accumulated delta reaches threshold', () => {
    const guard = createWheelGestureGuard();

    // Small 1.5px jitter -> blocked
    expect(
      guard.evaluate(
        { buttons: 0, deltaX: 0, deltaY: -1.5, shiftKey: false, metaKey: false, ctrlKey: true },
        1000
      )
    ).toEqual({ allowPinchZoom: false, allowSideWheelZoom: false });

    // Another 1.5px jitter (total 3.0 < 4) -> still blocked
    expect(
      guard.evaluate(
        { buttons: 0, deltaX: 0, deltaY: -1.5, shiftKey: false, metaKey: false, ctrlKey: true },
        1016
      )
    ).toEqual({ allowPinchZoom: false, allowSideWheelZoom: false });

    // Crosses threshold (total 4.5 >= 4) -> activated
    expect(
      guard.evaluate(
        { buttons: 0, deltaX: 0, deltaY: -1.5, shiftKey: false, metaKey: false, ctrlKey: true },
        1032
      )
    ).toEqual({ allowPinchZoom: true, allowSideWheelZoom: false });
  });

  it('blocks pinch during pan cooldown and blocks side-wheel zoom during vertical-scroll cooldown', () => {
    const guard = createWheelGestureGuard();

    // Diagonal 2-finger pan event (dy !== 0)
    expect(
      guard.evaluate(
        { buttons: 0, deltaX: 12, deltaY: 8, shiftKey: false, metaKey: false, ctrlKey: false },
        1000
      )
    ).toEqual({ allowPinchZoom: false, allowSideWheelZoom: false });

    // Pinch 80ms later -> blocked by 180ms pan cooldown
    expect(
      guard.evaluate(
        { buttons: 0, deltaX: 0, deltaY: -10, shiftKey: false, metaKey: false, ctrlKey: true },
        1080
      )
    ).toEqual({ allowPinchZoom: false, allowSideWheelZoom: false });

    // Horizontal momentum tail 120ms after diagonal pan -> blocked by 250ms vertical-scroll cooldown
    expect(
      guard.evaluate(
        { buttons: 0, deltaX: 10, deltaY: 0, shiftKey: false, metaKey: false, ctrlKey: false },
        1120
      )
    ).toEqual({ allowPinchZoom: false, allowSideWheelZoom: false });

    // Standalone mouse side-wheel after cooldown (300ms later) -> allowed
    expect(
      guard.evaluate(
        { buttons: 0, deltaX: -120, deltaY: 0, shiftKey: false, metaKey: false, ctrlKey: false },
        1300
      )
    ).toEqual({ allowPinchZoom: false, allowSideWheelZoom: true });
  });
});

describe('createWheelGestureOwnerTracker', () => {
  it('keeps page ownership while pointer is stationary even if MindMap slides underneath', () => {
    const tracker = createWheelGestureOwnerTracker();
    const mindMapEl = { id: 'mm-1' } as unknown as Element;

    const ev1 = {} as Event;
    expect(tracker.resolve(ev1, null, 500, 400)).toBe('page');

    // Cursor stays at (500, 400); MindMap slides under cursor
    const ev2 = {} as Event;
    expect(tracker.resolve(ev2, mindMapEl, 500, 400)).toBe('page');

    // Calling again for the same event in bubble phase still returns 'page'
    expect(tracker.resolve(ev2, mindMapEl, 500, 400)).toBe('page');

    // Small <= 12px jitter still stays locked to 'page'
    const ev3 = {} as Event;
    expect(tracker.resolve(ev3, mindMapEl, 508, 400)).toBe('page');
  });

  it('re-evaluates and locks to MindMap as soon as pointer moves (> 12px) onto MindMap', () => {
    const tracker = createWheelGestureOwnerTracker();
    const mindMapEl = { id: 'mm-1' } as unknown as Element;

    const ev1 = {} as Event;
    expect(tracker.resolve(ev1, null, 500, 400)).toBe('page');

    // Pointer moves (> 12px) onto MindMap -> immediately locks to mindMapEl
    const ev2 = {} as Event;
    expect(tracker.resolve(ev2, mindMapEl, 520, 400)).toBe(mindMapEl);

    // While pointer stays at (520, 400), stays locked to mindMapEl
    const ev3 = {} as Event;
    expect(tracker.resolve(ev3, null, 520, 400)).toBe(mindMapEl);
  });
});
