/**
 * The annotation document: one per image. Pure logic, no DOM and no Tauri. A document is
 * an immutable value: every edit is a `Command`, and `apply` returns a new document.
 */
import type { PixelImage } from '../ipc/pixels';
import { createContext, putPixels } from './canvas';
import { shapeOf, type Handle } from './shapes';

export type { Handle };

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A rectangle by its edges. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface Style {
  /** `#rrggbb` */
  readonly color: string;
  /** Stroke width in image pixels. */
  readonly width: number;
  /** In image pixels; used by the annotations that hold text. */
  readonly fontSize: number;
  /** Block size in image pixels of mosaic and blur; `DEFAULT_STRENGTH` if absent. */
  readonly strength?: number;
}

/** The kinds that a drag from one point to another describes. */
export interface TwoPointAnnotation {
  readonly kind: 'arrow' | 'line' | 'rectangle';
  readonly style: Style;
  readonly from: Point;
  readonly to: Point;
}

/** Freehand ink through the points the pointer passed. */
export interface StrokeAnnotation {
  readonly kind: 'pen' | 'highlighter';
  readonly style: Style;
  readonly points: readonly Point[];
}

/** A region whose pixels are destroyed in the output; until then it can still be edited. */
export interface RedactionAnnotation {
  readonly kind: 'mosaic' | 'blur';
  readonly style: Style;
  readonly from: Point;
  readonly to: Point;
}

/** A numbered step. Its number is its place among the markers, so none is stored. */
export interface MarkerAnnotation {
  readonly kind: 'marker';
  readonly style: Style;
  /** The centre of the disc, whose size follows the font size. */
  readonly at: Point;
}

export interface TextAnnotation {
  readonly kind: 'text';
  readonly style: Style;
  /** The top left corner of the first line. */
  readonly at: Point;
  /** Lines separated by `\n`. */
  readonly text: string;
}

/** An imported picture laid over the base: a layered image. */
export interface ImageAnnotation {
  readonly kind: 'image';
  readonly style: Style;
  readonly image: PixelImage;
  /** Top left and bottom right corners; the picture is scaled to them. */
  readonly from: Point;
  readonly to: Point;
}

/** A union, one member per geometry; further kinds join it here. */
export type NewAnnotation =
  | TwoPointAnnotation
  | StrokeAnnotation
  | RedactionAnnotation
  | MarkerAnnotation
  | TextAnnotation
  | ImageAnnotation;

export type Annotation = NewAnnotation & { readonly id: number };

export type Command =
  | { readonly type: 'add'; readonly annotation: NewAnnotation }
  | { readonly type: 'move'; readonly id: number; readonly dx: number; readonly dy: number }
  /** `handle` is one of `handlesOf(annotation)`, dragged to `to`. */
  | { readonly type: 'resize'; readonly id: number; readonly handle: string; readonly to: Point }
  | { readonly type: 'restyle'; readonly id: number; readonly style: Partial<Style> }
  /** New content for a text annotation; blank content is ignored. */
  | { readonly type: 'retext'; readonly id: number; readonly text: string }
  | { readonly type: 'delete'; readonly id: number }
  /**
   * Keeps the region between two opposite corners, within what is left of the image, and
   * removes the annotations wholly outside it.
   */
  | { readonly type: 'crop'; readonly from: Point; readonly to: Point }
  /**
   * Makes the board the region between two opposite corners, which may reach past the
   * base, where the board is white; removes the annotations wholly outside it.
   */
  | { readonly type: 'board'; readonly from: Point; readonly to: Point }
  /** Several edits as one undo step, e.g. to every annotation of a multiple selection. */
  | { readonly type: 'batch'; readonly commands: readonly Command[] };

/** What one undo step restores. A new editable property of the document goes here. */
export interface Content {
  readonly annotations: readonly Annotation[];
  /**
   * The board: what is output, in whole image pixels, the base where it lies within and
   * white elsewhere; just the base if absent.
   */
  readonly crop?: Box;
}

export interface AnnotationDocument extends Content {
  readonly base: PixelImage;
  readonly nextId: number;
  /** Undo stack, oldest first. */
  readonly past: readonly Content[];
  /** Redo stack, next step last. */
  readonly future: readonly Content[];
  /** What was last written to a file; see `isSaved`. */
  readonly savedContent?: Content;
  /** The file it was last written to, which plain save writes over; unknown if absent. */
  readonly savedPath?: string;
}

export function createDocument(base: PixelImage): AnnotationDocument {
  return { base, annotations: [], nextId: 1, past: [], future: [] };
}

/** How a picture laid on the board is drawn: nothing of it takes a style. */
const PICTURE_STYLE: Style = { color: '#000000', width: 1, fontSize: 24 };

/**
 * A white board the size of `picture`, with `picture` on it as the bottom layer: to be
 * selected, moved and resized like any other. Not an undo step.
 */
export function createBoard(picture: PixelImage): AnnotationDocument {
  const { width, height } = picture;
  // No pixels of its own: the board is white where no layer is.
  const base = { width, height, data: new Uint8ClampedArray(0) };
  const layer: Annotation = {
    kind: 'image',
    id: 1,
    style: PICTURE_STYLE,
    image: picture,
    from: { x: 0, y: 0 },
    to: { x: width, y: height },
  };
  return { base, annotations: [layer], nextId: 2, past: [], future: [] };
}

/** Applies one edit as one undo step. A command that changes nothing returns `document`. */
export function apply(document: AnnotationDocument, command: Command): AnnotationDocument {
  const next = edit(document, command);
  if (next === document) return document;
  return { ...next, past: [...document.past, contentOf(document)], future: [] };
}

export function undo(document: AnnotationDocument): AnnotationDocument {
  const previous = document.past.at(-1);
  if (!previous) return document;
  return {
    ...document,
    ...previous,
    past: document.past.slice(0, -1),
    future: [...document.future, contentOf(document)],
  };
}

export function redo(document: AnnotationDocument): AnnotationDocument {
  const next = document.future.at(-1);
  if (!next) return document;
  return {
    ...document,
    ...next,
    past: [...document.past, contentOf(document)],
    future: document.future.slice(0, -1),
  };
}

/** Records that `written`, this document or an earlier value of it, is now in a file. */
export function markSaved(
  document: AnnotationDocument,
  written: AnnotationDocument,
  path?: string,
): AnnotationDocument {
  return { ...document, savedContent: contentOf(written), savedPath: path ?? document.savedPath };
}

/** Whether the document looks the way it did when it was last written to a file. */
export function isSaved(document: AnnotationDocument): boolean {
  const { savedContent } = document;
  if (!savedContent) return false;
  const content = contentOf(document);
  return (Object.keys(content) as (keyof Content)[]).every((k) => content[k] === savedContent[k]);
}

const contentOf = ({ annotations, crop }: Content): Content => ({ annotations, crop });

/** The part of the base that is output. */
export function frameOf({ base, crop }: AnnotationDocument): Box {
  return crop ?? { left: 0, top: 0, right: base.width, bottom: base.height };
}

function cropped(document: AnnotationDocument, from: Point, to: Point): AnnotationDocument {
  const frame = frameOf(document);
  const within = (value: number, low: number, high: number) =>
    Math.round(Math.max(low, Math.min(high, value)));
  const xs = [from.x, to.x].map((x) => within(x, frame.left, frame.right));
  const ys = [from.y, to.y].map((y) => within(y, frame.top, frame.bottom));
  return boarded(document, { x: xs[0], y: ys[0] }, { x: xs[1], y: ys[1] });
}

/** The board set to the region between `from` and `to`, wherever they are. */
function boarded(document: AnnotationDocument, from: Point, to: Point): AnnotationDocument {
  const frame = frameOf(document);
  const xs = [from.x, to.x].map(Math.round);
  const ys = [from.y, to.y].map(Math.round);
  const crop = {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
  if (crop.left === crop.right || crop.top === crop.bottom) return document;
  if ((Object.keys(crop) as (keyof Box)[]).every((k) => crop[k] === frame[k])) return document;
  const annotations = document.annotations.filter((a) => {
    const { left, top, right, bottom } = shapeOf(a).bounds(a);
    return left < crop.right && right > crop.left && top < crop.bottom && bottom > crop.top;
  });
  return { ...document, annotations, crop };
}

function edit(document: AnnotationDocument, command: Command): AnnotationDocument {
  const { annotations, nextId } = document;
  switch (command.type) {
    case 'batch':
      return command.commands.reduce(edit, document);
    case 'crop':
      return cropped(document, command.from, command.to);
    case 'board':
      return boarded(document, command.from, command.to);
    case 'add': {
      const annotation = { ...command.annotation, id: nextId };
      if (shapeOf(annotation).isEmpty(annotation)) return document;
      return { ...document, annotations: [...annotations, annotation], nextId: nextId + 1 };
    }
    case 'delete': {
      const rest = annotations.filter((a) => a.id !== command.id);
      return rest.length === annotations.length ? document : { ...document, annotations: rest };
    }
    case 'move':
      if (command.dx === 0 && command.dy === 0) return document;
      return change(document, command.id, (a) =>
        shapeOf(a).translate(a, command.dx, command.dy),
      );
    case 'resize':
      return change(document, command.id, (a) => {
        const shape = shapeOf(a);
        const known = shape.handles(a).find((h) => h.id === command.handle);
        if (!known || (known.at.x === command.to.x && known.at.y === command.to.y)) return a;
        const resized = shape.resize(a, command.handle, command.to);
        return shape.isEmpty(resized) ? a : resized;
      });
    case 'retext':
      return change(document, command.id, (a) => {
        if (a.kind !== 'text' || a.text === command.text) return a;
        const edited = { ...a, text: command.text };
        return shapeOf(edited).isEmpty(edited) ? a : edited;
      });
    case 'restyle':
      return change(document, command.id, (a) => {
        // Nothing of a picture is drawn in a style.
        if (a.kind === 'image') return a;
        const style = { ...a.style, ...command.style };
        const same = (Object.keys(style) as (keyof Style)[]).every((k) => style[k] === a.style[k]);
        return same ? a : { ...a, style };
      });
  }
}

function change(
  document: AnnotationDocument,
  id: number,
  update: (annotation: Annotation) => Annotation,
): AnnotationDocument {
  const annotations = document.annotations.map((a) => (a.id === id ? update(a) : a));
  const unchanged = annotations.every((a, i) => a === document.annotations[i]);
  return unchanged ? document : { ...document, annotations };
}

/**
 * `image` as a layer for `document`, to be added with the `add` command: centred on
 * `centre`, or on what is in view, and shrunk if need be to fit there.
 */
export function imageLayer(
  document: AnnotationDocument,
  image: PixelImage,
  style: Style,
  centre?: Point,
): ImageAnnotation {
  const { left, top, right, bottom } = frameOf(document);
  const scale = Math.min(1, (right - left) / image.width, (bottom - top) / image.height);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const middle = centre ?? { x: (left + right) / 2, y: (top + bottom) / 2 };
  const from = { x: Math.round(middle.x - width / 2), y: Math.round(middle.y - height / 2) };
  const to = { x: from.x + width, y: from.y + height };
  return { kind: 'image', style, image, from, to };
}

/** The board: white, the base on it, every annotation drawn over, in order, as a new bitmap. */
export function composite(document: AnnotationDocument): PixelImage {
  const { width, height } = sizeOf(document);
  const context = createContext(width, height);
  drawBoard(context, document);
  return { width, height, data: context.getImageData(0, 0, width, height).data };
}

/** One annotation alone, at the size it has on the board, transparent around it. */
export function pictureOf(annotation: Annotation): PixelImage {
  const box = shapeOf(annotation).bounds(annotation);
  const width = Math.max(1, Math.round(box.right - box.left));
  const height = Math.max(1, Math.round(box.bottom - box.top));
  const context = createContext(width, height);
  const moved = { ...shapeOf(annotation).translate(annotation, -box.left, -box.top), id: annotation.id };
  shapeOf(moved).draw(context, moved, 0);
  return { width, height, data: context.getImageData(0, 0, width, height).data };
}

/** The board's size in pixels. */
export function sizeOf(document: AnnotationDocument) {
  const { left, top, right, bottom } = frameOf(document);
  return { width: right - left, height: bottom - top };
}

/**
 * Draws the board onto `context`, which is its size, over whatever was there: straight
 * onto the canvas on screen, with no bitmap made and copied on the way.
 */
export function drawBoard(context: CanvasRenderingContext2D, document: AnnotationDocument) {
  const { base } = document;
  const { left, top } = frameOf(document);
  const size = sizeOf(document);
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size.width, size.height);
  if (base.data.length > 0) putPixels(context, base, -left, -top);
  // Drawn moved to the board's corner, so that a redaction reads the pixels it lies on.
  const annotations = document.annotations.map((a) =>
    left === 0 && top === 0 ? a : { ...shapeOf(a).translate(a, -left, -top), id: a.id },
  );
  for (const annotation of annotations) {
    const { color, width: lineWidth } = annotation.style;
    context.save();
    Object.assign(context, {
      strokeStyle: color,
      fillStyle: color,
      lineWidth,
      lineCap: 'round',
      lineJoin: 'round',
    });
    shapeOf(annotation).draw(context, annotation, markerNumber({ annotations }, annotation.id));
    context.restore();
  }
}

/** The number shown on the marker `id`: 1 for the first marker in the list. */
export function markerNumber({ annotations }: Content, id: number): number {
  return annotations.filter((a) => a.kind === 'marker').findIndex((a) => a.id === id) + 1;
}

export function handlesOf(annotation: Annotation): Handle[] {
  return shapeOf(annotation).handles(annotation);
}

/** The topmost annotation within `tolerance` pixels of `point`. */
export function annotationAt(
  { annotations }: AnnotationDocument,
  point: Point,
  tolerance: number,
  /** Which annotations may be found; all of them unless said otherwise. */
  allowed: (annotation: Annotation) => boolean = () => true,
): Annotation | undefined {
  return annotations.findLast((a) => allowed(a) && shapeOf(a).distance(a, point) <= tolerance);
}

/** The annotations that `allowed` lets through and that touch the box between two corners. */
export function annotationsIn(
  { annotations }: AnnotationDocument,
  from: Point,
  to: Point,
  allowed: (annotation: Annotation) => boolean = () => true,
): Annotation[] {
  const box = {
    left: Math.min(from.x, to.x),
    top: Math.min(from.y, to.y),
    right: Math.max(from.x, to.x),
    bottom: Math.max(from.y, to.y),
  };
  return annotations.filter((a) => {
    if (!allowed(a)) return false;
    const { left, top, right, bottom } = shapeOf(a).bounds(a);
    return left <= box.right && right >= box.left && top <= box.bottom && bottom >= box.top;
  });
}
