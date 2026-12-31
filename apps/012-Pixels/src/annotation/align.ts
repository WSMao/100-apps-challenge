import type { Annotation, Box, Command } from './document';
import { shapeOf } from './shapes';

/** The six ways to line annotations up, and the two to space them evenly. */
export const ALIGNMENTS = [
  'left',
  'centre',
  'right',
  'top',
  'middle',
  'bottom',
  'spaceAcross',
  'spaceDown',
] as const;
export type Alignment = (typeof ALIGNMENTS)[number];

/** Spacing evenly needs one between two; lining up needs two. */
export function fewestFor(how: Alignment) {
  return how === 'spaceAcross' || how === 'spaceDown' ? 3 : 2;
}

/**
 * The moves that line `annotations` up against the box around them all, or space them
 * evenly between the two outermost, which stay put. Whole pixels; none for one that is
 * already in place.
 */
export function alignMoves(annotations: readonly Annotation[], how: Alignment): Command[] {
  if (annotations.length < fewestFor(how)) return [];
  const boxes = annotations.map((a) => ({ id: a.id, box: shapeOf(a).bounds(a) }));
  const all = {
    left: Math.min(...boxes.map((b) => b.box.left)),
    top: Math.min(...boxes.map((b) => b.box.top)),
    right: Math.max(...boxes.map((b) => b.box.right)),
    bottom: Math.max(...boxes.map((b) => b.box.bottom)),
  };
  const offsets = new Map<number, { dx: number; dy: number }>();
  const across = (box: Box) => (box.left + box.right) / 2;
  const down = (box: Box) => (box.top + box.bottom) / 2;

  if (how === 'spaceAcross' || how === 'spaceDown') {
    const horizontal = how === 'spaceAcross';
    const start = (box: Box) => (horizontal ? box.left : box.top);
    const size = (box: Box) => (horizontal ? box.right - box.left : box.bottom - box.top);
    const sorted = [...boxes].sort((a, b) => (horizontal ? across(a.box) - across(b.box) : down(a.box) - down(b.box)));
    const first = sorted[0].box;
    const last = sorted[sorted.length - 1].box;
    const span = (horizontal ? last.right : last.bottom) - start(first);
    const gap = (span - sorted.reduce((sum, b) => sum + size(b.box), 0)) / (sorted.length - 1);
    let at = start(first);
    for (const { id, box } of sorted) {
      const by = Math.round(at - start(box));
      offsets.set(id, horizontal ? { dx: by, dy: 0 } : { dx: 0, dy: by });
      at += size(box) + gap;
    }
  } else {
    for (const { id, box } of boxes) {
      const dx = {
        left: all.left - box.left,
        centre: (all.left + all.right) / 2 - across(box),
        right: all.right - box.right,
      }[how as 'left' | 'centre' | 'right'];
      const dy = {
        top: all.top - box.top,
        middle: (all.top + all.bottom) / 2 - down(box),
        bottom: all.bottom - box.bottom,
      }[how as 'top' | 'middle' | 'bottom'];
      offsets.set(id, { dx: Math.round(dx ?? 0), dy: Math.round(dy ?? 0) });
    }
  }
  return [...offsets]
    .filter(([, { dx, dy }]) => dx !== 0 || dy !== 0)
    .map(([id, { dx, dy }]) => ({ type: 'move', id, dx, dy }));
}
