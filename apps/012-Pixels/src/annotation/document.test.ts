import { describe, expect, it } from 'vitest';
import {
  apply,
  annotationAt,
  composite,
  createDocument,
  handlesOf,
  imageLayer,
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

/** Every pixel different from its neighbours: red counts columns, green counts rows. */
const gradient = (width = 40, height = 20) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set([x * 6, y * 12, 0, 255], (y * width + x) * 4);
  }
  return { width, height, data };
};

const onGradient = (...annotations: NewAnnotation[]) =>
  annotations.reduce(
    (document, annotation) => apply(document, { type: 'add', annotation }),
    createDocument(gradient()),
  );

const region = (
  kind: 'mosaic' | 'blur',
  from: { x: number; y: number },
  to: { x: number; y: number },
  strength = 10,
): NewAnnotation => ({ kind, style: { ...style, strength }, from, to });

describe('mosaic', () => {
  it('flattens each block to its average, only inside the region, leaving the base alone', () => {
    const document = onGradient(region('mosaic', { x: 10, y: 0 }, { x: 30, y: 10 }));

    const image = composite(document);

    // Columns 10..19 average 14.5 * 6, rows 0..9 average 4.5 * 12.
    expect(pixel(image, 10, 0)).toEqual([87, 54, 0, 255]);
    expect(pixel(image, 19, 9)).toEqual([87, 54, 0, 255]);
    expect(pixel(image, 20, 0)).toEqual([147, 54, 0, 255]);
    expect(pixel(image, 9, 0)).toEqual([54, 0, 0, 255]);
    expect(pixel(image, 10, 10)).toEqual([60, 120, 0, 255]);
    expect(pixel(document.base, 10, 0)).toEqual([60, 0, 0, 255]);
  });

  it('leaves no sliver block, and takes in partly covered and off-image pixels', () => {
    const image = composite(onGradient(region('mosaic', { x: 45, y: 25 }, { x: 28.5, y: -5 })));

    // Columns 28..39 are one block, not a block of 10 and a sliver of 2; rows likewise two of 10.
    expect(pixel(image, 28, 0)).toEqual([201, 54, 0, 255]);
    expect(pixel(image, 39, 9)).toEqual([201, 54, 0, 255]);
    expect(pixel(image, 39, 19)).toEqual([201, 174, 0, 255]);
  });
});

describe('blur', () => {
  it('keeps nothing of the region but its block averages, smoothly blended', () => {
    const blur = region('blur', { x: 10, y: 0 }, { x: 30, y: 10 });
    const image = composite(onGradient(blur));

    const reds = Array.from({ length: 20 }, (_, i) => pixel(image, 10 + i, 5)[0]);
    expect(reds[0]).toBe(87);
    expect(reds[19]).toBe(147);
    expect(reds.every((r, i) => i === 0 || r - reds[i - 1] >= 0)).toBe(true);
    expect(Math.max(...reds.slice(1).map((r, i) => r - reds[i]))).toBeLessThanOrEqual(6);
    expect(pixel(image, 9, 5)).toEqual([54, 60, 0, 255]);

    // Detail that averages out within a block cannot be told from none at all.
    const striped = onGradient(blur);
    for (let x = 10; x < 30; x++) striped.base.data[(5 * 40 + x) * 4] += x % 2 ? 4 : -4;
    expect(composite(striped).data).toEqual(image.data);
  });
});

describe('redacted regions', () => {
  it('cover what was drawn before them and not what comes after', () => {
    const line: NewAnnotation = { kind: 'line', style, from: { x: 0, y: 5 }, to: { x: 40, y: 5 } };
    const mosaic = region('mosaic', { x: 0, y: 0 }, { x: 40, y: 20 }, 20);

    expect(pixel(composite(onGradient(line, mosaic)), 5, 5)).not.toEqual(RED);
    expect(pixel(composite(onGradient(mosaic, line)), 5, 5)).toEqual(RED);
  });

  it('are found anywhere inside, and move, resize, change strength, delete and undo', () => {
    const document = onGradient(region('mosaic', { x: 10, y: 0 }, { x: 30, y: 10 }));
    expect(annotationAt(document, { x: 20, y: 5 }, 0)?.id).toBe(1);
    expect(annotationAt(document, { x: 35, y: 5 }, 0)).toBeUndefined();

    let edited = apply(document, { type: 'move', id: 1, dx: -10, dy: 0 });
    expect(pixel(composite(edited), 0, 0)).toEqual([27, 54, 0, 255]);
    expect(pixel(composite(edited), 25, 0)).toEqual([150, 0, 0, 255]);

    const corner = handlesOf(edited.annotations[0]).at(2)!;
    edited = apply(edited, { type: 'resize', id: 1, handle: corner.id, to: { x: 10, y: 10 } });
    expect(pixel(composite(edited), 15, 0)).toEqual([90, 0, 0, 255]);

    edited = apply(edited, { type: 'restyle', id: 1, style: { strength: 5 } });
    expect(pixel(composite(edited), 0, 0)).toEqual([12, 24, 0, 255]);

    edited = apply(edited, { type: 'delete', id: 1 });
    expect(composite(edited).data).toEqual(composite(onGradient()).data);
    expect(composite(undo(edited)).data).not.toEqual(composite(onGradient()).data);
  });
});

const cropTo = (
  from: { x: number; y: number },
  to: { x: number; y: number },
): Command => ({ type: 'crop', from, to });

describe('crop', () => {
  it('cuts the output to the region, keeping the pixels where they were', () => {
    const cropped = apply(onGradient(), cropTo({ x: 30, y: 15 }, { x: 10, y: 5 }));

    const image = composite(cropped);

    expect([image.width, image.height, image.data.length]).toEqual([20, 10, 800]);
    expect(pixel(image, 0, 0)).toEqual([60, 60, 0, 255]);
    expect(pixel(image, 19, 9)).toEqual([174, 168, 0, 255]);
    expect(cropped.base).toEqual(gradient());
  });

  it('snaps to whole pixels within what is left of the image', () => {
    const once = apply(onGradient(), cropTo({ x: -9, y: 4.6 }, { x: 20.2, y: 99 }));
    expect(once.crop).toEqual({ left: 0, top: 5, right: 20, bottom: 20 });

    const twice = apply(once, cropTo({ x: 10, y: 0 }, { x: 40, y: 10 }));
    expect(twice.crop).toEqual({ left: 10, top: 5, right: 20, bottom: 10 });
  });

  it('records no step when nothing would be cut, or nothing would be left', () => {
    const document = onGradient();
    const cropped = apply(document, cropTo({ x: 10, y: 5 }, { x: 30, y: 15 }));

    for (const command of [
      cropTo({ x: -5, y: -5 }, { x: 99, y: 99 }),
      cropTo({ x: 10, y: 5 }, { x: 10.2, y: 15 }),
    ]) {
      expect(apply(document, command)).toBe(document);
    }
    expect(apply(cropped, cropTo({ x: 0, y: 0 }, { x: 40, y: 20 }))).toBe(cropped);
    expect(apply(cropped, cropTo({ x: 35, y: 0 }, { x: 40, y: 20 }))).toBe(cropped);
  });

  it('removes what is wholly outside, clips what crosses, and undoes as one step', () => {
    const lineAt = (y: number): NewAnnotation => ({
      kind: 'line',
      style,
      from: { x: 0, y },
      to: { x: 100, y },
    });
    const document = added(
      lineAt(10), // above
      lineAt(30), // crossing
      markerAt(5), // left of it
      markerAt(30), // crossing its edge
      { ...label, at: { x: 75, y: 25 } }, // right of it
      { kind: 'mosaic', style, from: { x: 0, y: 45 }, to: { x: 100, y: 60 } }, // below
    );

    const cropped = apply(document, cropTo({ x: 40, y: 20 }, { x: 70, y: 40 }));

    expect(cropped.annotations.map((a) => a.id)).toEqual([2, 4]);
    expect(pixel(composite(cropped), 29, 10)).toEqual(RED);
    const restored = undo(cropped);
    expect([restored.crop, restored.annotations]).toEqual([undefined, document.annotations]);
    expect(composite(restored).width).toBe(100);
    expect(redo(restored).crop).toEqual(cropped.crop);
    expect(redo(restored).annotations).toEqual(cropped.annotations);
  });

  it('keeps ink that only reaches in with its width or head', () => {
    const document = added(
      { kind: 'line', style: { ...style, width: 12 }, from: { x: 0, y: 16 }, to: { x: 99, y: 16 } },
      { kind: 'highlighter', style, points: [{ x: 0, y: 46 }, { x: 99, y: 46 }] },
      { ...arrow, from: { x: 10, y: 14 }, to: { x: 60, y: 14 } },
    );

    const cropped = apply(document, cropTo({ x: 0, y: 20 }, { x: 100, y: 40 }));

    expect(cropped.annotations.map((a) => a.id)).toEqual([1, 2, 3]);
  });

  it('leaves a document unsaved until the crop is written or undone', () => {
    const document = onGradient();
    const saved = markSaved(document, document);

    const cropped = apply(saved, cropTo({ x: 10, y: 5 }, { x: 30, y: 15 }));

    expect(isSaved(cropped)).toBe(false);
    expect(isSaved(undo(cropped))).toBe(true);
  });
});

/** An opaque image of one colour. */
const solid = (width: number, height: number, rgba: number[]) => ({
  width,
  height,
  data: new Uint8ClampedArray(Array.from({ length: width * height }, () => rgba).flat()),
});
const BLUE = [0, 0, 255, 255];

describe('layered images', () => {
  const layered = (width: number, height: number, centre?: { x: number; y: number }) => {
    const document = createDocument(blank());
    const annotation = imageLayer(document, solid(width, height, BLUE), style, centre);
    return apply(document, { type: 'add', annotation });
  };

  it('puts an image in the middle at its own size', () => {
    const image = composite(layered(20, 10));

    expect([pixel(image, 40, 25), pixel(image, 59, 34)]).toEqual([BLUE, BLUE]);
    expect([pixel(image, 39, 25), pixel(image, 60, 34), pixel(image, 40, 35)]).toEqual([
      WHITE,
      WHITE,
      WHITE,
    ]);
  });

  it('centres an image on the point it is dropped at', () => {
    expect(layered(20, 10, { x: 20, y: 10 }).annotations[0]).toMatchObject({
      from: { x: 10, y: 5 },
      to: { x: 30, y: 15 },
    });
  });

  it('shrinks an image larger than what is in view to fit it, in proportion', () => {
    expect(layered(400, 100).annotations[0]).toMatchObject({
      from: { x: 0, y: 18 },
      to: { x: 100, y: 43 },
    });
  });

  it('moves, deletes and undoes like any annotation', () => {
    const moved = apply(layered(20, 10), { type: 'move', id: 1, dx: -40, dy: -25 });
    expect(pixel(composite(moved), 0, 0)).toEqual(BLUE);
    expect(annotationAt(moved, { x: 10, y: 5 }, 0)?.id).toBe(1);

    const deleted = apply(moved, { type: 'delete', id: 1 });
    expect(pixel(composite(deleted), 0, 0)).toEqual(WHITE);
    expect(pixel(composite(undo(deleted)), 0, 0)).toEqual(BLUE);
    expect(undo(undo(undo(deleted))).annotations).toEqual([]);
  });

  it('keeps its proportions when resized by a corner', () => {
    const document = layered(20, 10);
    const corner = handlesOf(document.annotations[0]).find((h) => h.at.x === 60 && h.at.y === 35)!;

    const resized = apply(document, {
      type: 'resize',
      id: 1,
      handle: corner.id,
      to: { x: 80, y: 36 },
    });

    expect(resized.annotations[0]).toMatchObject({ from: { x: 40, y: 25 }, to: { x: 80, y: 45 } });
    expect(pixel(composite(resized), 79, 44)).toEqual(BLUE);
  });

  it('is cut by the crop, and dropped when wholly outside it', () => {
    const across = apply(layered(20, 10), {
      type: 'crop',
      from: { x: 50, y: 0 },
      to: { x: 100, y: 60 },
    });
    const image = composite(across);
    expect([image.width, pixel(image, 0, 30), pixel(image, 10, 30)]).toEqual([50, BLUE, WHITE]);

    const outside = apply(layered(20, 10), {
      type: 'crop',
      from: { x: 70, y: 0 },
      to: { x: 100, y: 60 },
    });
    expect(outside.annotations).toEqual([]);
  });

  it('is destroyed by a redaction drawn over it, like the base', () => {
    const document = apply(layered(20, 10), {
      type: 'add',
      annotation: {
        kind: 'mosaic',
        style: { ...style, strength: 40 },
        from: { x: 20, y: 25 },
        to: { x: 60, y: 35 },
      },
    });

    expect(pixel(composite(document), 45, 30)).toEqual([128, 128, 255, 255]);
  });
});

describe('the style of a layered image', () => {
  it('has nothing to restyle, so no step is recorded', () => {
    const empty = createDocument(blank());
    const annotation = imageLayer(empty, solid(2, 2, BLUE), style);
    const document = apply(empty, { type: 'add', annotation });

    expect(apply(document, { type: 'restyle', id: 1, style: { color: '#000000' } })).toBe(document);
  });
});

describe('batches', () => {
  it('applies several edits as one undo step', () => {
    const two = added(arrow, { ...arrow, from: { x: 10, y: 50 }, to: { x: 80, y: 50 } });
    const moved = apply(two, {
      type: 'batch',
      commands: [
        { type: 'move', id: 1, dx: 5, dy: 0 },
        { type: 'move', id: 2, dx: 5, dy: 0 },
      ],
    });

    expect(moved.annotations.map((a) => (a.kind === 'arrow' ? a.from.x : 0))).toEqual([15, 15]);
    expect(undo(moved).annotations).toEqual(two.annotations);
    expect(moved.past).toHaveLength(two.past.length + 1);
  });

  it('changes nothing when none of its edits does', () => {
    const one = added(arrow);
    expect(apply(one, { type: 'batch', commands: [{ type: 'delete', id: 9 }] })).toBe(one);
  });
});

describe('board', () => {
  const boardTo = (from: { x: number; y: number }, to: { x: number; y: number }): Command => ({
    type: 'board',
    from,
    to,
  });

  it('grows past the base, white where the base does not reach, pixels where they were', () => {
    const grown = apply(onGradient(), boardTo({ x: -10, y: -5 }, { x: 50, y: 25 }));

    const image = composite(grown);

    expect([image.width, image.height]).toEqual([60, 30]);
    expect(pixel(image, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(pixel(image, 59, 29)).toEqual([255, 255, 255, 255]);
    expect(pixel(image, 10, 5)).toEqual(pixel(composite(onGradient()), 0, 0));
    expect(pixel(image, 49, 24)).toEqual(pixel(composite(onGradient()), 39, 19));
    expect(undo(grown).crop).toBeUndefined();
  });

  it('draws annotations where they lie on a board that starts left of and above the base', () => {
    const document = added({ kind: 'line', style, from: { x: 0, y: 10 }, to: { x: 40, y: 10 } });
    const grown = apply(document, boardTo({ x: -20, y: -20 }, { x: 40, y: 20 }));
    expect(pixel(composite(grown), 30, 30)).toEqual(RED);
    expect(pixel(composite(grown), 30, 10)).toEqual([255, 255, 255, 255]);
  });

  it('snaps to whole pixels and records no step when nothing changes or nothing is left', () => {
    const document = onGradient();
    expect(apply(document, boardTo({ x: -2.4, y: 0 }, { x: 40, y: 20.6 })).crop).toEqual({
      left: -2,
      top: 0,
      right: 40,
      bottom: 21,
    });
    expect(apply(document, boardTo({ x: 0, y: 0 }, { x: 0.2, y: 20 }))).toBe(document);
  });
});
