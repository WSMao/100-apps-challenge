/** PR #88 feedback (#85): the Mermaid editor owns horizontal / side wheel input (ADR-0005). */
import { describe, it, expect } from 'vitest';
import { routeEditorWheel } from '../src/utils/editorWheel.ts';

const base = { deltaX: 0, deltaY: 0, deltaMode: 0, shiftKey: false, ctrlKey: false, metaKey: false };

describe('routeEditorWheel', () => {
  it('pure side wheel (deltaX) scrolls the editor horizontally and is consumed', () => {
    expect(routeEditorWheel({ ...base, deltaX: 120 })).toEqual({ scrollLeftBy: 120, consume: true });
    expect(routeEditorWheel({ ...base, deltaX: -40 })).toEqual({ scrollLeftBy: -40, consume: true });
  });

  it('shift + vertical wheel scrolls horizontally', () => {
    expect(routeEditorWheel({ ...base, deltaY: 90, shiftKey: true })).toEqual({ scrollLeftBy: 90, consume: true });
  });

  it('a mostly-horizontal diagonal gesture scrolls horizontally', () => {
    expect(routeEditorWheel({ ...base, deltaX: 80, deltaY: 10 })).toEqual({ scrollLeftBy: 80, consume: true });
  });

  it('plain vertical wheel is left to native vertical scrolling', () => {
    expect(routeEditorWheel({ ...base, deltaY: 100 })).toEqual({ scrollLeftBy: 0, consume: false });
  });

  it('cmd/ctrl + vertical wheel is left untouched (no horizontal intent)', () => {
    expect(routeEditorWheel({ ...base, deltaY: -50, metaKey: true })).toEqual({ scrollLeftBy: 0, consume: false });
    expect(routeEditorWheel({ ...base, deltaY: -50, ctrlKey: true })).toEqual({ scrollLeftBy: 0, consume: false });
  });

  it('cmd/ctrl + horizontal wheel (deltaX dominant) still scrolls the editor horizontally', () => {
    expect(routeEditorWheel({ ...base, deltaX: 120, metaKey: true })).toEqual({ scrollLeftBy: 120, consume: true });
    expect(routeEditorWheel({ ...base, deltaX: -60, deltaY: 5, ctrlKey: true })).toEqual({ scrollLeftBy: -60, consume: true });
  });

  it('page-mode deltas are converted to pixels', () => {
    expect(routeEditorWheel({ ...base, deltaX: 1, deltaMode: 2 })).toEqual({ scrollLeftBy: 100, consume: true });
  });

  it('line-mode deltas are converted to pixels', () => {
    expect(routeEditorWheel({ ...base, deltaX: 3, deltaMode: 1 })).toEqual({ scrollLeftBy: 48, consume: true });
  });
});
