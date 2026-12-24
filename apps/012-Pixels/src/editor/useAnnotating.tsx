/**
 * Drawing on an annotation document: the tools, selection, text entry, undo and redo, on
 * a canvas the caller places. Shared by the editor and the whiteboard.
 */
import { alignMoves, type Alignment } from '../annotation/align';
import { keyOf } from '../ui/keys';
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  annotationAt,
  annotationsIn,
  apply,
  frameOf,
  handlesOf,
  redo,
  undo,
  type Annotation,
  type AnnotationDocument,
  type Box,
  type Command,
  type NewAnnotation,
  type Point,
  type Style,
} from '../annotation/document';
import { shapeOf } from '../annotation/shapes';
import { paintBoard } from '../ui/paint';
import { markRegion, markSelection, viewOf } from './canvasView';
import {
  cropByEdges,
  cursorFor,
  edgesAt,
  lockAxis,
  snapAngle,
  square,
  type Edges,
} from './gestures';
import { TextBox } from './TextBox';
import { ALL_KINDS, COLORS, FONT_SIZES, TOOL_KEYS, WIDTHS, type Tool } from './Toolbar';

/** How close, in screen pixels, the pointer must be to grab ink, a handle or an edge. */
const REACH = 8;
/** Moved less than this many screen pixels, a press and release is a click. */
const CLICK = 3;

/**
 * The backdrop is the picture lowest on the board, such as the capture it began with: it
 * is selected by a click, and moved or resized once selected.
 */
function isBackdrop(document: AnnotationDocument, annotation: Annotation) {
  return annotation.kind === 'image' && document.annotations[0]?.id === annotation.id;
}

/** How far, in image pixels, a duplicate lands from what it copies. */
const DUPLICATE_OFFSET = 16;

type Drag =
  /** `points` collects the pointer's path, for the freehand tools. */
  | { kind: 'draw'; from: Point; points: Point[] }
  /** `pressed` is the one pressed on, which a click without moving selects alone. */
  | { kind: 'move'; ids: readonly number[]; pressed: number; from: Point }
  /**
   * A box dragged out over empty space to select what it touches; `adds` keeps the rest.
   * Begun on the backdrop, `backdrop` is its id, which a click without moving selects.
   */
  | { kind: 'marquee'; from: Point; adds: boolean; backdrop?: number }
  /** Dragging copies of `sources` away, with Option held; the sources stay. */
  | { kind: 'copy'; sources: readonly Annotation[]; from: Point }
  | { kind: 'resize'; id: number; handle: string }
  /** Cropping by dragging edges of what is in view. */
  /** Edges of the picture dragged: to crop it, or with `board` to resize the board either way. */
  | {
      kind: 'edges';
      edges: Edges;
      frame: Box;
      board: boolean;
      /** Where it was pressed: the edges move as far as the pointer, not to it. */
      from: Point;
      /** The screen as it was at the press: the board resizing rescales it under the pointer. */
      toImage: (at: { clientX: number; clientY: number }) => Point;
    };

/** The modifier keys held while dragging. */
interface Held {
  shift: boolean;
}

/** `annotation` moved by `dx`, `dy`, as a new annotation to add. */
function copyOf({ id: _, ...annotation }: Annotation, dx: number, dy: number): NewAnnotation {
  return shapeOf(annotation as Annotation).translate(annotation as Annotation, dx, dy);
}

/** The edit that dragging to `to` stands for. */
function dragCommand(drag: Drag, to: Point, tool: Tool, style: Style, held: Held): Command | null {
  const offset = (from: Point) => {
    const moved = { dx: to.x - from.x, dy: to.y - from.y };
    return held.shift ? lockAxis(moved.dx, moved.dy) : moved;
  };
  switch (drag.kind) {
    case 'draw': {
      const { from } = drag;
      switch (tool) {
        case 'select':
        case 'text':
          return null;
        case 'pen':
          return { type: 'add', annotation: { kind: tool, style, points: [...drag.points, to] } };
        case 'highlighter': {
          // With Shift a straight stroke from where it started.
          const points = held.shift ? [from, snapAngle(from, to)] : [...drag.points, to];
          return { type: 'add', annotation: { kind: tool, style, points } };
        }
        case 'marker':
          return { type: 'add', annotation: { kind: tool, style, at: to } };
        case 'crop':
          return { type: 'crop', from, to };
        case 'arrow':
        case 'line':
          return {
            type: 'add',
            annotation: { kind: tool, style, from, to: held.shift ? snapAngle(from, to) : to },
          };
        default:
          return {
            type: 'add',
            annotation: { kind: tool, style, from, to: held.shift ? square(from, to) : to },
          };
      }
    }
    case 'move': {
      const by = offset(drag.from);
      return batch(drag.ids.map((id) => ({ type: 'move', id, ...by })));
    }
    case 'copy': {
      const { dx, dy } = offset(drag.from);
      return batch(drag.sources.map((a) => ({ type: 'add', annotation: copyOf(a, dx, dy) })));
    }
    case 'resize':
      return { type: 'resize', id: drag.id, handle: drag.handle, to };
    case 'edges': {
      const { frame, edges } = drag;
      const by = offset(drag.from);
      const edge = {
        x: (edges.left ? frame.left : frame.right) + by.dx,
        y: (edges.top ? frame.top : frame.bottom) + by.dy,
      };
      return { type: drag.board ? 'board' : 'crop', ...cropByEdges(frame, edges, edge) };
    }
    case 'marquee':
      return null;
  }
}

/** One edit as itself, several as one undo step. */
function batch(commands: Command[]): Command {
  return commands.length === 1 ? commands[0] : { type: 'batch', commands };
}

/** The pointer over the canvas with each tool. */
function cursorOf(tool: Tool): string {
  if (tool === 'select') return 'default';
  if (tool === 'text') return 'text';
  return 'crosshair';
}

/** The next value along `options` from `value`, one step up or down. */
function stepThrough(options: readonly number[], value: number, up: boolean): number {
  return up
    ? (options.find((o) => o > value) ?? options.at(-1)!)
    : (options.findLast((o) => o < value) ?? options[0]);
}

/** What each arrow key moves the selection by, before Shift. */
const NUDGES: Record<string, { dx: number; dy: number }> = {
  ArrowLeft: { dx: -1, dy: 0 },
  ArrowRight: { dx: 1, dy: 0 },
  ArrowUp: { dx: 0, dy: -1 },
  ArrowDown: { dx: 0, dy: 1 },
};

/** The text being typed: a new annotation, or the one `id` names. */
interface Draft {
  /** The document it is being written in. */
  documentId: number;
  id: number | null;
  at: Point;
  value: string;
  style: Style;
  screen: { left: number; top: number; scale: number };
}

/** Whether what was just drawn stays selected: not where the next one may start on top of it. */
const staysSelected = (kind: Annotation['kind']) =>
  kind !== 'pen' && kind !== 'highlighter' && kind !== 'marker';

interface Options {
  /** Which document is in view; `current` is `null` where there is none. */
  id: number | null;
  current: AnnotationDocument | null;
  /** Text still being typed is written back after its document has left the view. */
  documentOf(id: number): AnnotationDocument | undefined;
  write(id: number, next: AnnotationDocument): void;
  initialTool?: Tool;
  /** Whether undo, redo and delete keys are ours; not while a dialog is up. */
  keys?: boolean;
  /** A style has been drawn with or chosen. */
  remember?(style: Style): void;
  /** The tools on offer, which their letters take up; all of them unless said otherwise. */
  tools?: readonly Tool[];
  /** Whether Esc goes back to selecting; the whiteboard keeps Esc for closing. */
  escapeSelects?: boolean;
  /** A right click on the board where nothing is, to offer the board's own menu. */
  /**
   * A right click on the board: `picture` is the picture under the pointer, now selected,
   * and `overMark` says a mark lies there.
   */
  onBoardMenu?(at: { clientX: number; clientY: number; picture?: Annotation; overMark: boolean }): void;
}

export function useAnnotating({
  id,
  current,
  documentOf,
  write: writeTo,
  initialTool = 'select',
  keys = true,
  remember = () => {},
  tools = Object.keys(TOOL_KEYS) as Tool[],
  escapeSelects = true,
  onBoardMenu,
}: Options) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<Tool>(initialTool);
  const [style, setStyle] = useState<Style>({ color: COLORS[0][1], width: WIDTHS[2], fontSize: 24 });
  // Several with Cmd (Windows Ctrl) held while clicking.
  const [selectedIds, setSelectedIds] = useState<readonly number[]>([]);
  const setSelectedId = (one: number | null) => setSelectedIds(one === null ? [] : [one]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [preview, setPreview] = useState<Command | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  /** The kinds the select tool picks up, by click or box. */
  const [selectable, setSelectable] = useState<readonly Annotation['kind'][]>(ALL_KINDS);
  const allowed = (annotation: Annotation) => selectable.includes(annotation.kind);
  /** The box being dragged out to select, from corner to corner. */
  const [marquee, setMarquee] = useState<{ from: Point; to: Point } | null>(null);

  // While dragging, the edit is shown but not yet part of the history.
  // A crop is only outlined: applying it would move the picture from under the pointer.
  const shown = current && preview && preview.type !== 'crop' ? apply(current, preview) : current;
  const added = preview?.type === 'add' && shown !== current ? shown?.annotations.at(-1) : null;
  const shownIds = added && staysSelected(added.kind) ? [added.id] : selectedIds;
  const selection = shown?.annotations.filter((a) => shownIds.includes(a.id)) ?? [];
  // Handles, resizing and the toolbar's style are for one annotation at a time.
  const selected = selection.length === 1 ? selection[0] : undefined;
  // The image point at the canvas's top left corner.
  const frame = shown && frameOf(shown);
  const origin = { x: frame?.left ?? 0, y: frame?.top ?? 0 };

  /** Replaces the document in view. */
  function write(next: AnnotationDocument) {
    if (id !== null) writeTo(id, next);
  }

  // What belongs to the document just left goes with it: the text is kept, the rest dropped.
  useEffect(() => {
    if (draft && draft.documentId !== id) commitText();
    setSelectedId(null);
    setDrag(null);
    setPreview(null);
  }, [id]);

  // `shown` is a new object on every preview render; these two identify what it holds.
  useEffect(() => {
    if (!shown || !canvas.current) return;
    // The text being edited is in the box over the canvas, not on it as well.
    const annotations = shown.annotations.filter((a) => a.id !== draft?.id);
    paintBoard(canvas.current, { ...shown, annotations });
    const marked = selection.filter((a) => a.id !== draft?.id);
    if (marked.length > 0) markSelection(canvas.current, marked.flatMap(handlesOf), origin);
    if (preview?.type === 'crop') markRegion(canvas.current, preview.from, preview.to, origin);
    if (marquee) markRegion(canvas.current, marquee.from, marquee.to, origin);
  }, [current, preview, selectedIds, draft?.id, marquee]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // The text box keeps its own delete and undo.
      if (event.target instanceof HTMLTextAreaElement) return;
      if (!keys) return;
      // A select, input or button keeps its own keys.
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) {
        return;
      }
      const command = event.metaKey || event.ctrlKey;
      const key = keyOf(event);
      const letterTool = tools.find((t) => TOOL_KEYS[t] === key);
      const nudge = NUDGES[event.key];
      // Esc mid-drag drops just that drag, keeping the tool; another Esc then selects.
      if (key === 'escape' && drag) {
        setDrag(null);
        setPreview(null);
        setMarquee(null);
        event.preventDefault();
        return;
      }
      if (command && key === 'z') step(event.shiftKey ? redo : undo);
      else if (event.ctrlKey && key === 'y') step(redo);
      else if (command && key === 'd') duplicate();
      else if (key === 'delete' || key === 'backspace') remove();
      else if (command || event.altKey) return;
      else if (letterTool) chooseTool(letterTool);
      else if (key === 'escape' && escapeSelects && tool !== 'select' && !drag) chooseTool('select');
      else if (key === '[' || key === ']') stepStyle(key === ']');
      else if (nudge && selectedIds.length > 0) {
        const by = event.shiftKey ? 10 : 1;
        move(nudge.dx * by, nudge.dy * by);
      } else return;
      event.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function step(travel: (document: AnnotationDocument) => AnnotationDocument) {
    if (!current || drag) return;
    const next = travel(current);
    write(next);
    setSelectedIds(selectedIds.filter((id) => next.annotations.some((a) => a.id === id)));
  }

  function chooseTool(next: Tool) {
    setTool(next);
    if (next !== 'select') setSelectedId(null);
  }

  /** Applies `edit` to every selected annotation, as one undo step. */
  function eachSelected(edit: (id: number) => Command) {
    if (!current || drag || selectedIds.length === 0) return null;
    const next = apply(current, batch(selectedIds.map(edit)));
    if (next !== current) write(next);
    return next;
  }

  function move(dx: number, dy: number) {
    eachSelected((id) => ({ type: 'move', id, dx, dy }));
  }

  /** The annotations last added by `next`, `count` of them, to select. */
  const newest = (next: AnnotationDocument, count: number) =>
    next.annotations.slice(-count).map((a) => a.id);

  function duplicate() {
    if (!current || drag || selection.length === 0) return;
    const adds = selection.map((a): Command => ({
      type: 'add',
      annotation: copyOf(a, DUPLICATE_OFFSET, DUPLICATE_OFFSET),
    }));
    const next = apply(current, batch(adds));
    if (next === current) return;
    write(next);
    setSelectedIds(newest(next, adds.length));
  }

  /** One step thicker or thinner; the font size for what holds text. */
  function stepStyle(up: boolean) {
    const kind = selected?.kind ?? tool;
    if (kind === 'image') return;
    if (kind === 'text' || kind === 'marker') {
      restyle({ fontSize: stepThrough(FONT_SIZES, style.fontSize, up) });
    } else {
      restyle({ width: stepThrough(WIDTHS, style.width, up) });
    }
  }

  function remove() {
    if (eachSelected((id) => ({ type: 'delete', id }))) setSelectedIds([]);
  }

  function restyle(change: Partial<Style>) {
    setStyle({ ...style, ...change });
    remember({ ...style, ...change });
    eachSelected((id) => ({ type: 'restyle', id, style: change }));
  }

  function select(annotation: Annotation | undefined) {
    setSelectedId(annotation?.id ?? null);
    // A picture has no style to show in the toolbar.
    if (annotation && annotation.kind !== 'image') setStyle(annotation.style);
  }

  function openText(view: ReturnType<typeof viewOf>, at: Point, hit?: Annotation) {
    const existing = hit?.kind === 'text' ? hit : null;
    if (existing) select(existing);
    else setSelectedId(null);
    const corner = view.toScreen(existing?.at ?? at);
    setDraft({
      documentId: id!,
      id: existing?.id ?? null,
      at: existing?.at ?? at,
      value: existing?.text ?? '',
      style: existing?.style ?? style,
      screen: { left: corner.x, top: corner.y, scale: view.scale },
    });
  }

  function commitText() {
    if (!draft) return;
    setDraft(null);
    const { documentId, id: annotationId, at, value } = draft;
    // The document may be gone by now, e.g. with its tab.
    const document = documentOf(documentId);
    if (!document) return;
    const write = (next: AnnotationDocument) => writeTo(documentId, next);
    const inView = documentId === id;
    if (annotationId === null) {
      const annotation = { kind: 'text', style: draft.style, at, text: value } as const;
      const next = apply(document, { type: 'add', annotation });
      write(next);
      if (next !== document) {
        if (inView) setSelectedId(next.annotations.at(-1)!.id);
        remember(draft.style);
      }
    } else if (value.trim() === '') {
      write(apply(document, { type: 'delete', id: annotationId }));
      if (inView) setSelectedId(null);
    } else {
      write(apply(document, { type: 'retext', id: annotationId, text: value }));
    }
  }

  function onDoubleClick(event: ReactMouseEvent<HTMLCanvasElement>) {
    if (!current || draft) return;
    const view = viewOf(event.currentTarget, origin);
    const point = view.toImage(event);
    const hit = annotationAt(current, point, REACH / view.scale);
    if (hit?.kind === 'text') openText(view, point, hit);
  }

  /**
   * The edges of the picture that a press at `point` would drag: to crop with the crop
   * tool, or, selecting with nothing selected, to resize the board.
   */
  function edgesFor(point: Point, reach: number) {
    if (!current) return null;
    const board = tool === 'select' && selectedIds.length === 0;
    if (tool !== 'crop' && !board) return null;
    // A mark at the edge is picked up rather than the board; a picture, which may well
    // cover the whole board, is not.
    if (board && annotationAt(current, point, reach, (a) => allowed(a) && a.kind !== 'image')) {
      return null;
    }
    return edgesAt(frameOf(current), point, reach);
  }

  // The pointer handlers serve the canvas and the stage around it alike, measuring on the canvas.
  function onPointerDown(event: ReactPointerEvent<Element>) {
    // A press outside the text box only commits it, by taking its focus.
    if (event.button !== 0 || !current || draft || !canvas.current) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const { toImage, scale } = viewOf(canvas.current, origin);
    const point = toImage(event);
    const reach = REACH / scale;
    const handle =
      selected &&
      handlesOf(selected).find((h) => Math.hypot(h.at.x - point.x, h.at.y - point.y) <= reach);
    const edges = edgesFor(point, reach);
    // With the text tool a press on text edits it, even next to a handle.
    if (selected && handle && !(tool === 'text' && selected.kind === 'text')) {
      setDrag({ kind: 'resize', id: selected.id, handle: handle.id });
    } else if (edges) {
      setSelectedId(null);
      setDrag({
        kind: 'edges',
        edges,
        frame: frameOf(current),
        board: tool !== 'crop',
        from: point,
        toImage,
      });
    } else if (tool === 'select') {
      const hit = annotationAt(current, point, reach, allowed);
      const adds = event.metaKey || event.ctrlKey;
      // The backdrop is pressed through, unless selected: a drag over it still boxes the marks.
      const through = hit && isBackdrop(current, hit) && !selectedIds.includes(hit.id);
      if (!hit || through) {
        // A drag over empty space selects what its box touches.
        if (!adds) setSelectedIds([]);
        setDrag({ kind: 'marquee', from: point, adds, backdrop: through ? hit.id : undefined });
        return;
      }
      if (adds) {
        // Cmd-click adds to the selection, or takes away what is already in it.
        setSelectedIds(
          selectedIds.includes(hit.id)
            ? selectedIds.filter((id) => id !== hit.id)
            : [...selectedIds, hit.id],
        );
        return;
      }
      // Pressing on one of several selected drags them all.
      const group = selectedIds.includes(hit.id) ? selection : [hit];
      if (group.length < 2) select(hit);
      if (event.altKey) setDrag({ kind: 'copy', sources: group, from: point });
      else setDrag({ kind: 'move', ids: group.map((a) => a.id), pressed: hit.id, from: point });
    } else {
      setSelectedId(null);
      setDrag({ kind: 'draw', from: point, points: [point] });
    }
  }

  function onPointerMove(event: ReactPointerEvent<Element>) {
    if (!canvas.current) return;
    const view = viewOf(canvas.current, origin);
    const point = view.toImage(event);
    if (!drag) {
      const edges = edgesFor(point, REACH / view.scale);
      setCursor(edges ? cursorFor(edges) : null);
      return;
    }
    if (drag.kind === 'marquee') {
      setMarquee({ from: drag.from, to: point });
      return;
    }
    const at = drag.kind === 'edges' ? drag.toImage(event) : point;
    setPreview(dragCommand(drag, at, tool, style, { shift: event.shiftKey }));
    if (drag.kind === 'draw') drag.points.push(point);
  }

  function onPointerUp(event: ReactPointerEvent<Element>) {
    if (!drag || !current || !canvas.current) return;
    const view = viewOf(canvas.current, origin);
    const point = drag.kind === 'edges' ? drag.toImage(event) : view.toImage(event);
    const command = dragCommand(drag, point, tool, style, { shift: event.shiftKey });
    setDrag(null);
    setPreview(null);
    setMarquee(null);
    if (drag.kind === 'marquee') {
      const still = Math.hypot(point.x - drag.from.x, point.y - drag.from.y) * view.scale < CLICK;
      if (still && drag.backdrop !== undefined) {
        const id = drag.backdrop;
        setSelectedIds(drag.adds ? [...new Set([...selectedIds, id])] : [id]);
        return;
      }
      const touched = annotationsIn(current, drag.from, point, (a) => allowed(a) && !isBackdrop(current, a))
        .map((a) => a.id);
      setSelectedIds(drag.adds ? [...new Set([...selectedIds, ...touched])] : touched);
      return;
    }
    // The text box opens on release: opened on press, the press would take its focus.
    if (drag.kind === 'draw' && tool === 'text') {
      openText(view, point, annotationAt(current, point, REACH / view.scale));
      return;
    }
    if (!command) return;
    const next = apply(current, command);
    if (next === current) {
      // A click on one of several selected, without moving, selects it alone.
      if (drag.kind === 'move' && drag.ids.length > 1) select(current.annotations.find((a) => a.id === drag.pressed));
      return;
    }
    write(next);
    if (command.type === 'crop') {
      // The handles of what was selected may now be out of sight.
      setSelectedId(null);
      setTool('select');
    } else if (drag.kind === 'copy') {
      setSelectedIds(newest(next, drag.sources.length));
    } else if (command.type === 'add') {
      const { id, kind } = next.annotations.at(-1)!;
      if (staysSelected(kind)) setSelectedId(id);
      // Selecting an annotation takes its style, so drawing can be what changes it.
      remember(style);
    } else if (command.type === 'resize') {
      // Dragging a corner of a text or marker changes its font size.
      const resized = next.annotations.find((a) => a.id === command.id)!;
      if (resized.kind === 'image') return;
      setStyle(resized.style);
      remember(resized.style);
    }
  }

  return {
    style,
    setStyle,
    /** The board's size, in pixels. */
    boardSize: frame && { width: frame.right - frame.left, height: frame.bottom - frame.top },
    /** Resizes the board, its top left corner staying where it is; one undo step. */
    resizeBoard(width: number, height: number) {
      if (!current) return;
      const { left, top } = frameOf(current);
      write(apply(current, { type: 'board', from: { x: left, y: top }, to: { x: left + width, y: top + height } }));
    },
    /** Takes up the select tool with this annotation selected. */
    pick(annotationId: number) {
      setTool('select');
      setSelectedId(annotationId);
    },
    /** The image point under the pointer, if `target` is the canvas. */
    pointOn(target: Element, at: { clientX: number; clientY: number }) {
      const view = canvas.current;
      return view && target === view ? viewOf(view, origin).toImage(at) : undefined;
    },
    toolbar: {
      tool,
      onTool: chooseTool,
      style,
      onStyle: restyle,
      selectable,
      onSelectable: (kinds: readonly Annotation['kind'][]) => {
        setSelectable(kinds);
        setSelectedIds(selectedIds.filter((id) => {
          const a = current?.annotations.find((x) => x.id === id);
          return a && kinds.includes(a.kind);
        }));
      },
      selected: selection.length,
      onAlign: (how: Alignment) => {
        // One undo step for them all; nothing to undo when all were in line already.
        const moves = alignMoves(selection, how);
        if (current && !drag && moves.length > 0) write(apply(current, batch(moves)));
      },
      onUndo: current && current.past.length > 0 ? () => step(undo) : null,
      onRedo: current && current.future.length > 0 ? () => step(redo) : null,
    },
    /**
     * For the stage around the canvas: a press there near the picture's edge grabs it, and
     * elsewhere, selecting, lets go of what is selected.
     */
    stage: {
      style: { cursor: cursor ?? undefined },
      onPointerDown(event: ReactPointerEvent<Element>) {
        if (event.target === canvas.current || event.button !== 0 || !current || !canvas.current) return;
        const view = viewOf(canvas.current, origin);
        if (edgesFor(view.toImage(event), REACH / view.scale)) onPointerDown(event);
        else if (tool === 'select' && !(event.metaKey || event.ctrlKey)) setSelectedIds([]);
      },
      onPointerMove(event: ReactPointerEvent<Element>) {
        if (event.target !== canvas.current) onPointerMove(event);
      },
      onPointerUp(event: ReactPointerEvent<Element>) {
        if (event.target !== canvas.current) onPointerUp(event);
      },
    },
    canvas: {
      ref: canvas,
      style: { cursor: cursor ?? cursorOf(tool) },
      /** How many annotations are selected. */
      'data-selection': selection.length,
      /** How many of them are marks drawn on the board, leaving the backdrop out. */
      'data-marks': current ? selection.filter((a) => !isBackdrop(current, a)).length : 0,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onDoubleClick,
      onContextMenu: (event: ReactMouseEvent<HTMLCanvasElement>) => {
        event.preventDefault();
        if (!current || !onBoardMenu) return;
        const view = viewOf(event.currentTarget, origin);
        const point = view.toImage(event);
        const reach = REACH / view.scale;
        const top = annotationAt(current, point, reach);
        const picture = top?.kind === 'image' ? top : undefined;
        if (picture) setSelectedId(picture.id);
        // Pictures are what the board holds: only a mark there keeps its size out of the menu.
        const overMark = !!annotationAt(current, point, reach, (a) => a.kind !== 'image');
        onBoardMenu({ clientX: event.clientX, clientY: event.clientY, picture, overMark });
      },
      onPointerCancel: () => {
        setDrag(null);
        setPreview(null);
        setMarquee(null);
      },
    },
    textBox: draft && draft.documentId === id && (
      <TextBox
        value={draft.value}
        style={draft.style}
        {...draft.screen}
        onChange={(value) => setDraft({ ...draft, value })}
        onCommit={commitText}
        onCancel={() => setDraft(null)}
      />
    ),
  };
}
