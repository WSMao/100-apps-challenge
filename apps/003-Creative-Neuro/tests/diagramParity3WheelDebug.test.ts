/** PR #88 round 6 (#85): dev-only wheel inspector (`?wheelDebug=1`), pure seams. */
import { describe, it, expect } from 'vitest';
import {
  isWheelDebugEnabled,
  snapshotWheelEvent,
  formatWheelSnapshot,
} from '../src/utils/wheelDebug.ts';

describe('isWheelDebugEnabled', () => {
  it('is on only for wheelDebug=1', () => {
    expect(isWheelDebugEnabled('?wheelDebug=1')).toBe(true);
    expect(isWheelDebugEnabled('?foo=2&wheelDebug=1')).toBe(true);
  });

  it('is off by default and for any other value', () => {
    expect(isWheelDebugEnabled('')).toBe(false);
    expect(isWheelDebugEnabled('?wheelDebug=0')).toBe(false);
    expect(isWheelDebugEnabled('?wheelDebug')).toBe(false);
    expect(isWheelDebugEnabled('?other=1')).toBe(false);
  });
});

describe('snapshotWheelEvent', () => {
  const ev = {
    deltaX: 12,
    deltaY: -3,
    deltaZ: 0,
    deltaMode: 1,
    shiftKey: true,
    ctrlKey: false,
    metaKey: false,
    altKey: true,
    defaultPrevented: false,
  };

  it('prefers data-testid, then falls back to the tag name, for the target', () => {
    expect(snapshotWheelEvent({ ...ev, target: { getAttribute: () => 'diagram-mermaid-panel-x', tagName: 'DIV' } }, null).target).toBe('diagram-mermaid-panel-x');
    expect(snapshotWheelEvent({ ...ev, target: { getAttribute: () => null, tagName: 'CANVAS' } }, null).target).toBe('canvas');
    expect(snapshotWheelEvent({ ...ev, target: null }, null).target).toBe('(none)');
  });

  it('copies every delta, mode and modifier and names the consumer', () => {
    const snap = snapshotWheelEvent({ ...ev, target: { getAttribute: () => null, tagName: 'DIV' } }, 'editor');
    expect(snap).toMatchObject({
      deltaX: 12, deltaY: -3, deltaZ: 0, deltaMode: 1,
      shift: true, ctrl: false, meta: false, alt: true,
      consumer: 'editor', defaultPrevented: false,
    });
  });

  it('reports "none" when no handler claimed the event', () => {
    const snap = snapshotWheelEvent({ ...ev, defaultPrevented: true, target: null }, null);
    expect(snap.consumer).toBe('none');
    expect(snap.defaultPrevented).toBe(true);
  });
});

describe('formatWheelSnapshot', () => {
  it('lists the fields users should copy into the issue', () => {
    const text = formatWheelSnapshot({
      deltaX: 1, deltaY: 2, deltaZ: 0, deltaMode: 0,
      shift: false, ctrl: false, meta: true, alt: false,
      target: 'cm-scroller', consumer: 'canvas', defaultPrevented: true,
    });
    expect(text).toContain('deltaX: 1');
    expect(text).toContain('deltaY: 2');
    expect(text).toContain('meta: true');
    expect(text).toContain('target: cm-scroller');
    expect(text).toContain('handled by: canvas');
    expect(text).toContain('defaultPrevented: true');
  });
});
