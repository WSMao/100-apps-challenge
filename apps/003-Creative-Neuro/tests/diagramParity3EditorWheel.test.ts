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

  it('cmd + vertical wheel is left untouched (no horizontal intent)', () => {
    expect(routeEditorWheel({ ...base, deltaY: -50, metaKey: true })).toEqual({ scrollLeftBy: 0, consume: false });
  });

  // Round 7 (#85): real-device events. Logitech Options+ maps the thumb wheel to "zoom", i.e. ctrl + vertical wheel.
  it('real device event: ctrl + fractional deltaY -2.087 (deltaX 0) scrolls the editor horizontally', () => {
    expect(routeEditorWheel({ ...base, ctrlKey: true, deltaX: 0, deltaY: -2.087 })).toEqual({ scrollLeftBy: 2.087, consume: true });
  });

  it('real device event: ctrl + fractional deltaY 40.1177 (deltaX 0) scrolls the editor horizontally', () => {
    expect(routeEditorWheel({ ...base, ctrlKey: true, deltaX: 0, deltaY: 40.1177 })).toEqual({ scrollLeftBy: -40.1177, consume: true });
  });

  it('ctrl + vertical wheel respects deltaMode, and ctrl + cmd stays untouched', () => {
    expect(routeEditorWheel({ ...base, ctrlKey: true, deltaY: 3, deltaMode: 1 })).toEqual({ scrollLeftBy: -48, consume: true });
    expect(routeEditorWheel({ ...base, ctrlKey: true, metaKey: true, deltaY: 40 })).toEqual({ scrollLeftBy: 0, consume: false });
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
  // Round 6 (#85): tolerant routing for devices whose side wheel reports a sizeable deltaY too.
  it('an unmodified event with deltaX at least half of deltaY still counts as horizontal', () => {
    expect(routeEditorWheel({ ...base, deltaX: 6, deltaY: 10 })).toEqual({ scrollLeftBy: 6, consume: true });
    expect(routeEditorWheel({ ...base, deltaX: -5, deltaY: 10 })).toEqual({ scrollLeftBy: -5, consume: true });
  });

  it('a vertical-dominant event with only incidental deltaX is NOT hijacked', () => {
    expect(routeEditorWheel({ ...base, deltaX: 3, deltaY: 100 })).toEqual({ scrollLeftBy: 0, consume: false });
    expect(routeEditorWheel({ ...base, deltaX: 4, deltaY: 9 })).toEqual({ scrollLeftBy: 0, consume: false });
  });

  it('shift + an event carrying both axes scrolls by the dominant one', () => {
    expect(routeEditorWheel({ ...base, deltaX: 2, deltaY: 90, shiftKey: true })).toEqual({ scrollLeftBy: 90, consume: true });
    expect(routeEditorWheel({ ...base, deltaX: -80, deltaY: 3, shiftKey: true })).toEqual({ scrollLeftBy: -80, consume: true });
  });

  it('plain deltaY scrolls horizontally only when the editor cannot scroll vertically but can horizontally', () => {
    const horizontalOnly = { canScrollX: true, canScrollY: false };
    expect(routeEditorWheel({ ...base, deltaY: 100, ...horizontalOnly })).toEqual({ scrollLeftBy: 100, consume: true });
    expect(routeEditorWheel({ ...base, deltaY: -30, ...horizontalOnly })).toEqual({ scrollLeftBy: -30, consume: true });
  });

  it('plain deltaY is never hijacked while the editor can scroll vertically or has no horizontal overflow', () => {
    expect(routeEditorWheel({ ...base, deltaY: 100, canScrollX: true, canScrollY: true })).toEqual({ scrollLeftBy: 0, consume: false });
    expect(routeEditorWheel({ ...base, deltaY: 100, canScrollX: false, canScrollY: false })).toEqual({ scrollLeftBy: 0, consume: false });
    expect(routeEditorWheel({ ...base, deltaY: 100 })).toEqual({ scrollLeftBy: 0, consume: false });
  });

  it('cmd/ctrl + plain deltaY stays untouched even for a horizontal-only editor', () => {
    expect(routeEditorWheel({ ...base, deltaY: 100, metaKey: true, canScrollX: true, canScrollY: false })).toEqual({ scrollLeftBy: 0, consume: false });
  });
});
