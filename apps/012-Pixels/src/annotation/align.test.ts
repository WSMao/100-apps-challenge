import { describe, expect, it } from 'vitest';
import { alignMoves } from './align';
import { apply, createDocument, type Annotation, type AnnotationDocument } from './document';

const style = { color: '#e5484d', width: 2, fontSize: 24 };
/** A rectangle from (x, y), w wide and h high. */
const box = (id: number, x: number, y: number, w: number, h: number): Annotation => ({
  kind: 'rectangle',
  id,
  style,
  from: { x, y },
  to: { x: x + w, y: y + h },
});

/** Where each rectangle's top-left corner ends up. */
function after(annotations: Annotation[], how: Parameters<typeof alignMoves>[1]) {
  let document: AnnotationDocument = { ...createDocument({ width: 400, height: 400, data: new Uint8ClampedArray(0) }), annotations };
  document = apply(document, { type: 'batch', commands: alignMoves(annotations, how) });
  return document.annotations.map((a) => (a.kind === 'rectangle' ? [a.from.x, a.from.y] : null));
}

describe('aligning annotations', () => {
  const three = [box(1, 10, 10, 20, 20), box(2, 100, 50, 40, 10), box(3, 40, 200, 10, 30)];

  it('lines them up against the box around them all', () => {
    expect(after(three, 'left')).toEqual([[10, 10], [10, 50], [10, 200]]);
    expect(after(three, 'right')).toEqual([[120, 10], [100, 50], [130, 200]]);
    expect(after(three, 'centre')).toEqual([[65, 10], [55, 50], [70, 200]]);
    expect(after(three, 'top')).toEqual([[10, 10], [100, 10], [40, 10]]);
    expect(after(three, 'bottom')).toEqual([[10, 210], [100, 220], [40, 200]]);
    expect(after(three, 'middle')).toEqual([[10, 110], [100, 115], [40, 105]]);
  });

  it('spaces them evenly between the outermost two, which stay put', () => {
    // Across: 10–30, 40–50 and 100–140 are 70 wide in 130, leaving 30 between each.
    expect(after(three, 'spaceAcross')).toEqual([[10, 10], [100, 50], [60, 200]]);
    // Down: 10–30, 50–60 and 200–230 leave 160 of room, 80 between each.
    expect(after(three, 'spaceDown')).toEqual([[10, 10], [100, 110], [40, 200]]);
  });

  it('does nothing for too few, or for those already in line', () => {
    expect(alignMoves(three.slice(0, 2), 'spaceAcross')).toEqual([]);
    expect(alignMoves([three[0]], 'left')).toEqual([]);
    expect(alignMoves([box(1, 10, 0, 5, 5), box(2, 10, 50, 9, 9)], 'left')).toEqual([]);
  });
});
