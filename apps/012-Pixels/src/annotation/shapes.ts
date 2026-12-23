/**
 * What differs between annotation kinds. A new kind adds a member to `NewAnnotation`
 * and an entry to `shapes`; commands and undo/redo stay as they are.
 */
import type {
  Annotation,
  Box,
  ImageAnnotation,
  MarkerAnnotation,
  Point,
  RedactionAnnotation,
  StrokeAnnotation,
  TextAnnotation,
  TwoPointAnnotation,
} from './document';
import type { PixelImage } from '../ipc/pixels';
import { createContext } from './canvas';
import { segment, triangle, union, type Distance } from './geometry';
import { redact } from './redaction';

export interface Handle {
  readonly id: string;
  readonly at: Point;
}

export interface Shape<A extends Annotation> {
  isEmpty(annotation: A): boolean;
  /** A box around all the ink. */
  bounds(annotation: A): Box;
  translate(annotation: A, dx: number, dy: number): A;
  handles(annotation: A): Handle[];
  resize(annotation: A, handle: string, to: Point): A;
  /** Distance from `point` to the ink; zero or less means on it. */
  distance(annotation: A, point: Point): number;
  /**
   * Draws onto `context`, which already holds everything underneath and is set to stroke
   * and fill in the annotation's colour and width, with round ends. `markerNumber` is the
   * number a marker shows.
   */
  draw(context: CanvasRenderingContext2D, annotation: A, markerNumber: number): void;
}

type TwoPoint = TwoPointAnnotation | RedactionAnnotation | ImageAnnotation;

/** The behaviour the two-point kinds share. */
const twoPoint = {
  isEmpty: ({ from, to }: TwoPoint) => from.x === to.x && from.y === to.y,
  translate: <A extends TwoPoint>(annotation: A, dx: number, dy: number): A => {
    const shift = ({ x, y }: Point) => ({ x: x + dx, y: y + dy });
    return { ...annotation, from: shift(annotation.from), to: shift(annotation.to) };
  },
  handles: ({ from, to }: TwoPoint): Handle[] => [
    { id: 'from', at: from },
    { id: 'to', at: to },
  ],
  resize: <A extends TwoPoint>(annotation: A, handle: string, to: Point): A => ({
    ...annotation,
    [handle]: to,
  }),
};

// A corner is named after the points it takes its x and y from, so it keeps its name
// when dragged past the opposite one.
const CORNERS = ['from:from', 'to:from', 'to:to', 'from:to'];

type End = 'from' | 'to';

function path(context: CanvasRenderingContext2D, points: readonly Point[]) {
  context.beginPath();
  for (const { x, y } of points) context.lineTo(x, y);
}

function corners({ from, to }: TwoPoint): Point[] {
  return [from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }];
}

function outline(annotation: TwoPoint, width: number): Distance {
  const c = corners(annotation);
  return union(...c.map((corner, i) => segment(corner, c[(i + 1) % 4], width)));
}

/** The block size of mosaic and blur where the style names none. */
export const DEFAULT_STRENGTH = 16;

/** The kinds that two opposite corners describe. */
const cornered = {
  ...twoPoint,
  handles: (annotation: TwoPoint) =>
    corners(annotation).map((at, i) => ({ id: CORNERS[i], at })),
  resize<A extends TwoPoint>(annotation: A, handle: string, to: Point): A {
    const [x, y] = handle.split(':') as [End, End];
    const next = { from: { ...annotation.from }, to: { ...annotation.to } };
    next[x].x = to.x;
    next[y].y = to.y;
    return { ...annotation, ...next };
  },
};

const redaction = {
  ...cornered,
  // A region without area covers nothing.
  isEmpty: ({ from, to }: TwoPoint) => from.x === to.x || from.y === to.y,
  bounds: ({ from, to }: RedactionAnnotation) => boundsOf([from, to]),
  distance({ from, to }: TwoPoint, { x, y }: Point) {
    const outside = (value: number, a: number, b: number) =>
      Math.max(Math.min(a, b) - value, 0, value - Math.max(a, b));
    return Math.hypot(outside(x, from.x, to.x), outside(y, from.y, to.y));
  },
  draw(context: CanvasRenderingContext2D, { kind, from, to, style }: RedactionAnnotation) {
    redact(context, kind, from, to, style.strength ?? DEFAULT_STRENGTH);
  },
};

/** How much broader the highlighter is than a pen of the same width. */
const HIGHLIGHTER_WIDTH = 4;

const HEAD_SPREAD = Math.PI / 7;

function arrowParts({ from, to, style }: TwoPoint) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const head = Math.min(length, 8 + style.width * 3);
  const back = (spread: number) => ({
    x: to.x - head * Math.cos(angle + spread),
    y: to.y - head * Math.sin(angle + spread),
  });
  const tip = [to, back(HEAD_SPREAD), back(-HEAD_SPREAD)] as const;
  // The shaft stops inside the head, so its round cap does not blunt the tip.
  const inset = Math.min(length, head * 0.8);
  const neck = { x: to.x - inset * Math.cos(angle), y: to.y - inset * Math.sin(angle) };
  return { shaft: [from, neck] as const, tip };
}

function arrowDistance(annotation: TwoPoint): Distance {
  const { shaft, tip } = arrowParts(annotation);
  return union(segment(shaft[0], shaft[1], annotation.style.width), triangle(...tip));
}

function boundsOf(points: readonly Point[]): Box {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const least = (values: number[]) => values.reduce((a, b) => Math.min(a, b));
  const most = (values: number[]) => values.reduce((a, b) => Math.max(a, b));
  return { left: least(xs), top: least(ys), right: most(xs), bottom: most(ys) };
}

/** The box around `points` and `margin` beyond them. */
function boundsAround(points: readonly Point[], margin: number): Box {
  const { left, top, right, bottom } = boundsOf(points);
  return { left: left - margin, top: top - margin, right: right + margin, bottom: bottom + margin };
}

// A box handle names the side it takes its x from and the side it takes its y from.
function boxHandles({ left, top, right, bottom }: Box): Handle[] {
  return [
    { id: 'left:top', at: { x: left, y: top } },
    { id: 'right:top', at: { x: right, y: top } },
    { id: 'right:bottom', at: { x: right, y: bottom } },
    { id: 'left:bottom', at: { x: left, y: bottom } },
  ];
}

/** The corner a box handle drags, and the opposite one, which stays put. */
function cornersOf(box: Box, handle: string) {
  const [x, y] = handle.split(':') as ['left' | 'right', 'top' | 'bottom'];
  return {
    dragged: { x: box[x], y: box[y] },
    anchor: {
      x: box[x === 'left' ? 'right' : 'left'],
      y: box[y === 'top' ? 'bottom' : 'top'],
    },
  };
}

type Stroke = StrokeAnnotation;

const stroke = {
  isEmpty: ({ points }: Stroke) =>
    points.every((p) => p.x === points[0].x && p.y === points[0].y),
  translate: <A extends Stroke>(annotation: A, dx: number, dy: number): A => ({
    ...annotation,
    points: annotation.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
  }),
  handles: ({ points }: Stroke) => boxHandles(boundsOf(points)),
  resize<A extends Stroke>(annotation: A, handle: string, to: Point): A {
    const { dragged, anchor } = cornersOf(boundsOf(annotation.points), handle);
    // A flat stroke has no extent to scale along that axis.
    const scale = (value: number, from: number, was: number, now: number) =>
      was === from ? value : from + ((value - from) * (now - from)) / (was - from);
    const points = annotation.points.map((p) => ({
      x: scale(p.x, anchor.x, dragged.x, to.x),
      y: scale(p.y, anchor.y, dragged.y, to.y),
    }));
    return { ...annotation, points };
  },
};

function strokeDistance({ points }: Stroke, width: number, { x, y }: Point): number {
  let nearest = Infinity;
  for (let i = 1; i < points.length; i++) {
    nearest = Math.min(nearest, segment(points[i - 1], points[i], width)(x, y));
  }
  return nearest;
}

const MARKER_RADIUS = 0.75;
const MIN_FONT_SIZE = 8;

const fontSizeFor = (size: number) => Math.max(MIN_FONT_SIZE, Math.round(size));

const fontOf = (size: number) => `${size}px system-ui, sans-serif`;

/** Black on light colours, white on dark ones. `color` is `#rrggbb`. */
function inkOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#000000' : '#ffffff';
}

const radiusOf = ({ style }: MarkerAnnotation) => style.fontSize * MARKER_RADIUS;

const shiftAt = <A extends { readonly at: Point }>(annotation: A, dx: number, dy: number): A => ({
  ...annotation,
  at: { x: annotation.at.x + dx, y: annotation.at.y + dy },
});

const marker: Shape<MarkerAnnotation & Annotation> = {
  isEmpty: () => false,
  translate: shiftAt,
  bounds: (annotation) => boundsAround([annotation.at], radiusOf(annotation)),
  handles: (annotation) => boxHandles(marker.bounds(annotation)),
  resize(annotation, _handle, to) {
    const reach = Math.max(Math.abs(to.x - annotation.at.x), Math.abs(to.y - annotation.at.y));
    const fontSize = fontSizeFor(reach / MARKER_RADIUS);
    if (fontSize === annotation.style.fontSize) return annotation;
    return { ...annotation, style: { ...annotation.style, fontSize } };
  },
  distance: (annotation, p) =>
    Math.hypot(p.x - annotation.at.x, p.y - annotation.at.y) - radiusOf(annotation),
  draw(context, annotation, markerNumber) {
    const { at, style } = annotation;
    context.beginPath();
    context.arc(at.x, at.y, radiusOf(annotation), 0, 2 * Math.PI);
    context.fill();
    context.fillStyle = inkOn(style.color);
    context.font = fontOf(style.fontSize);
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(String(markerNumber), at.x, at.y);
  },
};

const LINE_HEIGHT = 1.25;

function textBox({ at, text, style }: TextAnnotation): Box {
  // Only a canvas knows how wide the glyphs of a font are.
  const context = createContext(1, 1);
  context.font = fontOf(style.fontSize);
  const lines = text.split('\n');
  const width = lines.reduce((w, line) => Math.max(w, context.measureText(line).width), 0);
  return {
    left: at.x,
    top: at.y,
    right: at.x + width,
    bottom: at.y + lines.length * style.fontSize * LINE_HEIGHT,
  };
}

const text: Shape<TextAnnotation & Annotation> = {
  isEmpty: (annotation) => annotation.text.trim() === '',
  translate: shiftAt,
  bounds: textBox,
  handles: (annotation) => boxHandles(textBox(annotation)),
  resize(annotation, handle, to) {
    const box = textBox(annotation);
    const { dragged, anchor } = cornersOf(box, handle);
    const height = box.bottom - box.top;
    // How far the drag went away from the anchor, never past it.
    const stretched = Math.max(0, (to.y - anchor.y) * Math.sign(dragged.y - anchor.y));
    const fontSize = fontSizeFor((annotation.style.fontSize * stretched) / height);
    if (fontSize === annotation.style.fontSize) return annotation;
    const resized = { ...annotation, style: { ...annotation.style, fontSize } };
    const next = textBox(resized);
    const at = {
      x: anchor.x === box.left ? anchor.x : anchor.x - (next.right - next.left),
      y: anchor.y === box.top ? anchor.y : anchor.y - (next.bottom - next.top),
    };
    return { ...resized, at };
  },
  distance(annotation, { x, y }) {
    const { left, top, right, bottom } = textBox(annotation);
    return Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
  },
  draw(context, { at, text, style }) {
    context.font = fontOf(style.fontSize);
    context.textBaseline = 'middle';
    text.split('\n').forEach((line, i) => {
      context.fillText(line, at.x, at.y + (i + 0.5) * style.fontSize * LINE_HEIGHT);
    });
  },
};

const bitmaps = new WeakMap<PixelImage, HTMLCanvasElement>();

/** `drawImage` takes a canvas, not raw pixels; each picture is put on one once. */
function bitmapOf(image: PixelImage): HTMLCanvasElement {
  let bitmap = bitmaps.get(image);
  if (!bitmap) {
    const context = createContext(image.width, image.height);
    const pixels = context.createImageData(image.width, image.height);
    pixels.data.set(image.data);
    context.putImageData(pixels, 0, 0);
    bitmap = context.canvas;
    bitmaps.set(image, bitmap);
  }
  return bitmap;
}

const layeredImage: Shape<ImageAnnotation & Annotation> = {
  isEmpty: redaction.isEmpty,
  translate: twoPoint.translate,
  bounds: ({ from, to }) => boundsOf([from, to]),
  handles: ({ from, to }) => boxHandles(boundsOf([from, to])),
  // In proportion, so that a picture is never stretched; the opposite corner stays put.
  resize(annotation, handle, to) {
    const box = boundsOf([annotation.from, annotation.to]);
    const { dragged, anchor } = cornersOf(box, handle);
    const sign = { x: Math.sign(dragged.x - anchor.x), y: Math.sign(dragged.y - anchor.y) };
    const { width, height } = annotation.image;
    const scale = Math.max(
      ((to.x - anchor.x) * sign.x) / width,
      ((to.y - anchor.y) * sign.y) / height,
    );
    if (scale <= 0) return annotation;
    const corner = {
      x: anchor.x + sign.x * Math.max(1, Math.round(width * scale)),
      y: anchor.y + sign.y * Math.max(1, Math.round(height * scale)),
    };
    const { left, top, right, bottom } = boundsOf([anchor, corner]);
    return { ...annotation, from: { x: left, y: top }, to: { x: right, y: bottom } };
  },
  distance: redaction.distance,
  draw(context, { image, from, to }) {
    context.drawImage(bitmapOf(image), from.x, from.y, to.x - from.x, to.y - from.y);
  },
};

type Of<K extends Annotation['kind']> = Annotation & { kind: K };

const shapes: { [K in Annotation['kind']]: Shape<Of<K>> } = {
  line: {
    ...twoPoint,
    bounds: ({ from, to, style }) => boundsAround([from, to], style.width / 2),
    distance: ({ from, to, style }, p) => segment(from, to, style.width)(p.x, p.y),
    draw(context, { from, to }) {
      path(context, [from, to]);
      context.stroke();
    },
  },
  arrow: {
    ...twoPoint,
    bounds: (annotation) =>
      boundsAround([annotation.from, ...arrowParts(annotation).tip], annotation.style.width / 2),
    distance: (annotation, p) => arrowDistance(annotation)(p.x, p.y),
    draw(context, annotation) {
      const { shaft, tip } = arrowParts(annotation);
      path(context, shaft);
      context.stroke();
      path(context, tip);
      context.fill();
    },
  },
  pen: {
    ...stroke,
    bounds: ({ points, style }) => boundsAround(points, style.width / 2),
    distance: (annotation, p) => strokeDistance(annotation, annotation.style.width, p),
    draw(context, { points }) {
      path(context, points);
      context.stroke();
    },
  },
  highlighter: {
    ...stroke,
    bounds: ({ points, style }) => boundsAround(points, (style.width * HIGHLIGHTER_WIDTH) / 2),
    distance: (annotation, p) =>
      strokeDistance(annotation, annotation.style.width * HIGHLIGHTER_WIDTH, p),
    draw(context, { points, style }) {
      context.lineWidth = style.width * HIGHLIGHTER_WIDTH;
      context.globalAlpha = 0.4;
      // One path, so ink does not build up where the stroke crosses itself.
      path(context, points);
      context.stroke();
    },
  },
  marker,
  text,
  image: layeredImage,
  mosaic: redaction,
  blur: redaction,
  rectangle: {
    ...cornered,
    bounds: ({ from, to, style }) => boundsAround([from, to], style.width / 2),
    distance: (annotation, p) => outline(annotation, annotation.style.width)(p.x, p.y),
    draw(context, annotation) {
      path(context, corners(annotation));
      context.closePath();
      context.stroke();
    },
  },
};

export function shapeOf<A extends Annotation>(annotation: A): Shape<A> {
  // The table is keyed by kind, so the entry matches the annotation.
  return shapes[annotation.kind] as unknown as Shape<A>;
}
