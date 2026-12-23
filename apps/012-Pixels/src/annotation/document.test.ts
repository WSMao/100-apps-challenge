import { describe, expect, it } from 'vitest';
import {
  apply,
  annotationAt,
  composite,
  createDocument,
  handlesOf,
  isSaved,
  markSaved,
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
