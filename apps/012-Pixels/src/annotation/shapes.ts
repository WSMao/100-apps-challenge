/**
 * What differs between annotation kinds. A new kind adds a member to `NewAnnotation`
 * and an entry to `shapes`; commands and undo/redo stay as they are.
 */
import type { PixelImage } from '../ipc/pixels';
import type { Annotation, Point, TwoPointAnnotation } from './document';
import { ink, segment, triangle, union, type Distance } from './raster';

export interface Handle {
  readonly id: string;
  readonly at: Point;
}

export interface Shape<A extends Annotation> {
  isEmpty(annotation: A): boolean;
  translate(annotation: A, dx: number, dy: number): A;
  handles(annotation: A): Handle[];
  resize(annotation: A, handle: string, to: Point): A;
  /** Distance from `point` to the ink; zero or less means on it. */
  distance(annotation: A, point: Point): number;
  /** Draws into `image`, which already holds everything underneath. */
  draw(image: PixelImage, annotation: A): void;
}

type TwoPoint = TwoPointAnnotation;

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

/** Inks a shape that reaches at most `reach` pixels beyond the box around `points`. */
function inkAround(
  image: PixelImage,
  color: string,
  points: readonly Point[],
  reach: number,
  distance: Distance,
) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const bounds = {
    left: Math.min(...xs) - reach,
    top: Math.min(...ys) - reach,
    right: Math.max(...xs) + reach,
    bottom: Math.max(...ys) + reach,
  };
  ink(image, color, bounds, distance);
}

function corners({ from, to }: TwoPoint): Point[] {
  return [from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }];
}

function outline(annotation: TwoPoint, width: number): Distance {
  const c = corners(annotation);
  return union(...c.map((corner, i) => segment(corner, c[(i + 1) % 4], width)));
}

const HEAD_SPREAD = Math.PI / 7;

function arrowParts({ from, to, style }: TwoPoint): { points: Point[]; distance: Distance } {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const head = Math.min(length, 8 + style.width * 3);
  const back = (spread: number) => ({
    x: to.x - head * Math.cos(angle + spread),
    y: to.y - head * Math.sin(angle + spread),
  });
  const wings = [back(HEAD_SPREAD), back(-HEAD_SPREAD)];
  // The shaft stops inside the head, so its round cap does not blunt the tip.
  const inset = Math.min(length, head * 0.8);
  const neck = { x: to.x - inset * Math.cos(angle), y: to.y - inset * Math.sin(angle) };
  return {
    points: [from, to, ...wings],
    distance: union(segment(from, neck, style.width), triangle(to, wings[0], wings[1])),
  };
}

type Of<K extends Annotation['kind']> = Annotation & { kind: K };

const shapes: { [K in Annotation['kind']]: Shape<Of<K>> } = {
  line: {
    ...twoPoint,
    distance: ({ from, to, style }, p) => segment(from, to, style.width)(p.x, p.y),
    draw(image, { from, to, style }) {
      inkAround(image, style.color, [from, to], style.width, segment(from, to, style.width));
    },
  },
  arrow: {
    ...twoPoint,
    distance: (annotation, p) => arrowParts(annotation).distance(p.x, p.y),
    draw(image, annotation) {
      const { points, distance } = arrowParts(annotation);
      inkAround(image, annotation.style.color, points, annotation.style.width, distance);
    },
  },
  rectangle: {
    ...twoPoint,
    handles: (annotation) => corners(annotation).map((at, i) => ({ id: CORNERS[i], at })),
    resize(annotation, handle, to) {
      const [x, y] = handle.split(':') as [End, End];
      const next = { from: { ...annotation.from }, to: { ...annotation.to } };
      next[x].x = to.x;
      next[y].y = to.y;
      return { ...annotation, ...next };
    },
    distance: (annotation, p) => outline(annotation, annotation.style.width)(p.x, p.y),
    draw(image, annotation) {
      const { color, width } = annotation.style;
      inkAround(image, color, corners(annotation), width, outline(annotation, width));
    },
  },
};

export function shapeOf<A extends Annotation>(annotation: A): Shape<A> {
  // The table is keyed by kind, so the entry matches the annotation.
  return shapes[annotation.kind] as unknown as Shape<A>;
}
