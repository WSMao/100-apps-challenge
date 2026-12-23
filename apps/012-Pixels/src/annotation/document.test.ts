import { describe, expect, it } from 'vitest';
import {
  apply,
  annotationAt,
  composite,
  createDocument,
  handlesOf,
  isSaved,
  markSaved,
  markerNumber,
  redo,
  undo,
  type Command,
  type NewAnnotation,
} from './document';

const blank = (width = 100, height = 60) => ({
  width,
  height,
  data: new Uint8ClampedArray(width * height * 4).fill(255),
});
const style = { color: '#ff0000', width: 4, fontSize: 24 };
const arrow: NewAnnotation = { kind: 'arrow', style, from: { x: 10, y: 30 }, to: { x: 80, y: 30 } };

const added = (...annotations: NewAnnotation[]) =>
  annotations.reduce(
    (document, annotation) => apply(document, { type: 'add', annotation }),
    createDocument(blank()),
  );

describe('annotation document', () => {
  it('starts as the captured image with no annotations', () => {
    const base = blank(1, 1);

    const document = createDocument(base);

    expect(document.base).toBe(base);
    expect(document.annotations).toEqual([]);
  });

  it('adds annotations in order, each with its own id and style', () => {
    const document = added(arrow, { ...arrow, kind: 'line', style: { ...style, width: 2 } });

    expect(document.annotations.map((a) => [a.kind, a.style.width])).toEqual([
      ['arrow', 4],
      ['line', 2],
    ]);
    expect(new Set(document.annotations.map((a) => a.id)).size).toBe(2);
  });

  it('moves an annotation', () => {
    const document = apply(added(arrow), { type: 'move', id: 1, dx: 5, dy: -10 });

    expect(document.annotations[0]).toMatchObject({ from: { x: 15, y: 20 }, to: { x: 85, y: 20 } });
  });

  it('restyles one annotation and leaves the others', () => {
    const document = apply(added(arrow, arrow), {
      type: 'restyle',
      id: 2,
      style: { color: '#0000ff', width: 12 },
    });

    expect(document.annotations.map((a) => a.style)).toEqual([
      style,
      { color: '#0000ff', width: 12, fontSize: 24 },
    ]);
  });

  it('deletes an annotation', () => {
    const document = apply(added(arrow, arrow), { type: 'delete', id: 1 });

    expect(document.annotations.map((a) => a.id)).toEqual([2]);
  });

  it('undoes and redoes every kind of edit, step by step', () => {
    const steps = [added()];
    for (const command of [
      { type: 'add', annotation: arrow },
      { type: 'move', id: 1, dx: 5, dy: 5 },
      { type: 'restyle', id: 1, style: { width: 12 } },
      { type: 'delete', id: 1 },
    ] as const) {
      steps.push(apply(steps.at(-1)!, command));
    }

    let document = steps.at(-1)!;
    for (let i = steps.length - 2; i >= 0; i--) {
      document = undo(document);
      expect(document.annotations).toEqual(steps[i].annotations);
    }
    for (let i = 1; i < steps.length; i++) {
      document = redo(document);
      expect(document.annotations).toEqual(steps[i].annotations);
    }
  });

  it('has nothing to undo or redo when new, and a new edit drops the redo stack', () => {
    const fresh = added();
    expect(undo(fresh)).toBe(fresh);
    expect(redo(fresh)).toBe(fresh);

    const edited = apply(undo(added(arrow)), { type: 'add', annotation: arrow });
    expect(redo(edited)).toBe(edited);
  });

  it('keeps each document history to itself', () => {
    const one = added(arrow);
    const two = added(arrow);

    expect(undo(one).annotations).toEqual([]);
    expect(two.annotations).toHaveLength(1);
  });

  it('records no step for a command that changes nothing', () => {
    const document = added(arrow);

    for (const command of [
      { type: 'move', id: 1, dx: 0, dy: 0 },
      { type: 'restyle', id: 1, style: { color: style.color } },
      { type: 'delete', id: 99 },
      { type: 'add', annotation: { ...arrow, to: arrow.from } },
    ] as const) {
      expect(apply(document, command)).toBe(document);
    }
  });
});

const pixel = (image: { width: number; data: Uint8ClampedArray }, x: number, y: number) => [
  ...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4),
];
const RED = [255, 0, 0, 255];
const WHITE = [255, 255, 255, 255];

describe('compositing', () => {
  it('returns a new bitmap of the base size and leaves the base alone', () => {
    const document = added(arrow);

    const image = composite(document);

    expect([image.width, image.height]).toEqual([100, 60]);
    expect(image.data).not.toBe(document.base.data);
    expect(pixel(document.base, 40, 30)).toEqual(WHITE);
  });

  it('draws a line in its colour and thickness', () => {
    const image = composite(added({ ...arrow, kind: 'line' }));

    expect([28, 30, 31].map((y) => pixel(image, 40, y))).toEqual([RED, RED, RED]);
    expect([26, 33].map((y) => pixel(image, 40, y))).toEqual([WHITE, WHITE]);
    expect(pixel(image, 90, 30)).toEqual(WHITE);
  });

  it('gives an arrow a head at its end, not at its start', () => {
    const image = composite(added(arrow));

    expect(pixel(image, 67, 25)).toEqual(RED);
    expect(pixel(image, 23, 25)).toEqual(WHITE);
  });

  it('draws a rectangle as an outline, whichever way it was dragged', () => {
    const image = composite(
      added({ kind: 'rectangle', style, from: { x: 80, y: 50 }, to: { x: 20, y: 10 } }),
    );

    expect([pixel(image, 50, 10), pixel(image, 20, 30), pixel(image, 79, 30)]).toEqual([
      RED,
      RED,
      RED,
    ]);
    expect(pixel(image, 50, 30)).toEqual(WHITE);
  });

  it('draws over a transparent base, as the whiteboard needs', () => {
    const base = { width: 100, height: 60, data: new Uint8ClampedArray(100 * 60 * 4) };
    const document = apply(createDocument(base), { type: 'add', annotation: arrow });

    const image = composite(document);

    expect(pixel(image, 40, 30)).toEqual(RED);
    expect(pixel(image, 40, 50)).toEqual([0, 0, 0, 0]);
  });
});

const box: NewAnnotation = { kind: 'rectangle', style, from: { x: 20, y: 10 }, to: { x: 60, y: 40 } };

describe('selecting and resizing', () => {
  const handleAt = (annotation: Parameters<typeof handlesOf>[0], x: number, y: number) =>
    handlesOf(annotation).find((h) => h.at.x === x && h.at.y === y)!.id;

  it('finds the topmost annotation under a point, by its ink', () => {
    const document = added(box, { ...arrow, kind: 'line', from: { x: 0, y: 10 } });

    expect(annotationAt(document, { x: 40, y: 40 }, 3)?.id).toBe(1);
    expect(annotationAt(document, { x: 70, y: 26 }, 3)?.id).toBe(2);
    expect(annotationAt(document, { x: 40, y: 30 }, 3)).toBeUndefined();
  });

  it('resizes a line by either end', () => {
    const document = added(arrow);
    const handle = handleAt(document.annotations[0], 80, 30);

    const resized = apply(document, { type: 'resize', id: 1, handle, to: { x: 90, y: 5 } });

    expect(resized.annotations[0]).toMatchObject({ from: arrow.from, to: { x: 90, y: 5 } });
    expect(undo(resized).annotations).toEqual(document.annotations);
  });

  it('resizes a rectangle by any corner, keeping the opposite one', () => {
    const document = added(box);
    const handle = handleAt(document.annotations[0], 60, 10);

    const resized = apply(document, { type: 'resize', id: 1, handle, to: { x: 70, y: 5 } });

    const at = handlesOf(resized.annotations[0]).map((h) => h.at);
    expect(at).toHaveLength(4);
    expect(at).toContainEqual({ x: 20, y: 40 });
    expect(at).toContainEqual({ x: 70, y: 5 });
  });
});

describe('saved state', () => {
  const blank = () => createDocument({ width: 4, height: 4, data: new Uint8ClampedArray(64) });
  const line: Command = {
    type: 'add',
    annotation: {
      kind: 'line',
      style: { color: '#000000', width: 2, fontSize: 24 },
      from: { x: 0, y: 0 },
      to: { x: 3, y: 3 },
    },
  };

  it('is unsaved until marked, and again after an edit', () => {
    expect(isSaved(blank())).toBe(false);

    const document = blank();
    const saved = markSaved(document, document);
    expect(isSaved(saved)).toBe(true);
    expect(isSaved(apply(saved, line))).toBe(false);
  });

  it('is saved again when undo or redo returns to what was written', () => {
    const drawn = apply(blank(), line);
    const saved = markSaved(drawn, drawn);

    expect(isSaved(undo(saved))).toBe(false);
    expect(isSaved(redo(undo(saved)))).toBe(true);
  });

  it('stays unsaved for edits made while the file was being written', () => {
    const written = blank();
    const edited = apply(written, line);

    expect(isSaved(markSaved(edited, written))).toBe(false);
  });
});

const pen: NewAnnotation = {
  kind: 'pen',
  style,
  points: [
    { x: 10, y: 10 },
    { x: 40, y: 10 },
    { x: 40, y: 50 },
  ],
};

describe('freehand pen', () => {
  it('draws through every point, and is found by its ink', () => {
    const document = added(pen);
    const image = composite(document);

    expect([pixel(image, 25, 10), pixel(image, 40, 30)]).toEqual([RED, RED]);
    expect(pixel(image, 25, 30)).toEqual(WHITE);
    expect(annotationAt(document, { x: 40, y: 30 }, 3)?.id).toBe(1);
    expect(annotationAt(document, { x: 25, y: 30 }, 3)).toBeUndefined();
  });

  it('moves, and scales from a corner of its bounds', () => {
    const moved = apply(added(pen), { type: 'move', id: 1, dx: 5, dy: 5 });
    const corner = handlesOf(moved.annotations[0]).find((h) => h.at.x === 45 && h.at.y === 55)!;

    const scaled = apply(moved, { type: 'resize', id: 1, handle: corner.id, to: { x: 75, y: 35 } });

    expect(scaled.annotations[0]).toMatchObject({
      points: [
        { x: 15, y: 15 },
        { x: 75, y: 15 },
        { x: 75, y: 35 },
      ],
    });
  });

  it('is not added by a click that draws nothing', () => {
    const document = added({ ...pen, points: [{ x: 5, y: 5 }] });

    expect(document.annotations).toEqual([]);
  });
});

describe('highlighter', () => {
  const highlighter: NewAnnotation = {
    kind: 'highlighter',
    style: { ...style, color: '#0000ff' },
    points: [
      { x: 10, y: 30 },
      { x: 80, y: 30 },
      { x: 40, y: 30 },
    ],
  };

  it('is a broad translucent band that leaves what is under it readable', () => {
    const image = composite(added(highlighter));

    // Four times the stroke width, and no darker where the stroke crosses itself.
    const [r, g, b] = pixel(image, 20, 36);
    expect(r).toBeGreaterThan(100);
    expect(r).toBeLessThan(200);
    expect([g, b]).toEqual([r, 255]);
    expect(pixel(image, 60, 30)).toEqual(pixel(image, 20, 30));
    expect(pixel(image, 20, 42)).toEqual(WHITE);
    expect(annotationAt(added(highlighter), { x: 20, y: 37 }, 0)?.id).toBe(1);
  });
});

const markerAt = (x: number): NewAnnotation => ({ kind: 'marker', style, at: { x, y: 30 } });

describe('numbered markers', () => {
  const numbers = (document: ReturnType<typeof added>) =>
    document.annotations
      .filter((a) => a.kind === 'marker')
      .map((a) => markerNumber(document, a.id));

  it('are numbered from 1 by list order, counting markers only', () => {
    const document = added(markerAt(10), arrow, markerAt(40), markerAt(70));

    expect(numbers(document)).toEqual([1, 2, 3]);
  });

  it('closes the gap when one in the middle is deleted, and reopens it on undo', () => {
    const document = added(markerAt(20), markerAt(50), markerAt(80));

    const deleted = apply(document, { type: 'delete', id: 2 });

    expect(numbers(deleted)).toEqual([1, 2]);
    expect(numbers(undo(deleted))).toEqual([1, 2, 3]);
  });

  it('composites the number each marker has now, on a disc of its colour', () => {
    const three = added(markerAt(20), markerAt(50), markerAt(80));
    const deleted = apply(three, { type: 'delete', id: 2 });

    const image = composite(deleted);

    // The disc is 0.75 of the font size in radius; white digits sit inside it.
    expect(pixel(image, 80, 14)).toEqual(RED);
    expect(pixel(image, 50, 30)).toEqual(WHITE);
    const same = composite(added(markerAt(20), markerAt(80)));
    expect(image.data).toEqual(same.data);
    expect(annotationAt(three, { x: 50, y: 45 }, 0)?.id).toBe(2);
  });

  it('grows with its font size, by the toolbar or by a corner', () => {
    const document = added(markerAt(40));
    const corner = handlesOf(document.annotations[0]).at(2)!;

    const resized = apply(document, {
      type: 'resize',
      id: 1,
      handle: corner.id,
      to: { x: 70, y: 60 },
    });

    expect(corner.at).toEqual({ x: 58, y: 48 });
    expect(resized.annotations[0].style.fontSize).toBe(40);
    expect(resized.annotations[0]).toMatchObject({ at: { x: 40, y: 30 } });
  });
});

const label: NewAnnotation = { kind: 'text', style, at: { x: 10, y: 5 }, text: 'HHHH\nHH' };

/** Whether any pixel of the box is not white. */
const inked = (image: ReturnType<typeof composite>, x0: number, y0: number, x1: number, y1: number) => {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) if (pixel(image, x, y)[1] !== 255) return true;
  }
  return false;
};

describe('text', () => {
  it('composites each line with a font, down and right of its position', () => {
    const image = composite(added(label));

    expect(inked(image, 10, 5, 90, 35)).toBe(true);
    expect(inked(image, 10, 35, 90, 60)).toBe(true);
    expect(inked(image, 0, 0, 10, 60)).toBe(false);
  });

  it('is found anywhere in its box, and moves', () => {
    const document = apply(added(label), { type: 'move', id: 1, dx: 5, dy: 5 });

    expect(annotationAt(document, { x: 20, y: 25 }, 0)?.id).toBe(1);
    expect(annotationAt(document, { x: 10, y: 25 }, 0)).toBeUndefined();
  });

  it('has editable content, one undo step per edit', () => {
    const document = added(label);

    const edited = apply(document, { type: 'retext', id: 1, text: '改' });

    expect(edited.annotations[0]).toMatchObject({ text: '改' });
    expect(undo(edited).annotations).toEqual(document.annotations);
    expect(apply(edited, { type: 'retext', id: 1, text: '改' })).toBe(edited);
  });

  it('is never blank', () => {
    expect(added({ ...label, text: ' \n' }).annotations).toEqual([]);
    const document = added(label);
    expect(apply(document, { type: 'retext', id: 1, text: '' })).toBe(document);
  });

  it('scales its font size by a corner, keeping the opposite corner', () => {
    const document = added(label);
    const [topLeft, , bottomRight] = handlesOf(document.annotations[0]);

    const resized = apply(document, {
      type: 'resize',
      id: 1,
      handle: bottomRight.id,
      to: { x: bottomRight.at.x, y: topLeft.at.y + (bottomRight.at.y - topLeft.at.y) * 2 },
    });

    expect(resized.annotations[0].style.fontSize).toBe(48);
    expect(handlesOf(resized.annotations[0])[0].at).toEqual({ x: 10, y: 5 });
  });
});
