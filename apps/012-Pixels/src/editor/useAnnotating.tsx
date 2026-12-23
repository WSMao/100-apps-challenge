/**
 * Drawing on an annotation document: the tools, selection, text entry, undo and redo, on
 * a canvas the caller places. Shared by the editor and the whiteboard.
 */
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  annotationAt,
  apply,
  composite,
  frameOf,
  handlesOf,
  redo,
  undo,
  type Annotation,
  type AnnotationDocument,
  type Command,
  type Point,
  type Style,
} from '../annotation/document';
import { paint } from '../ui/paint';
import { markRegion, markSelection, viewOf } from './canvasView';
import { TextBox } from './TextBox';
import { COLORS, WIDTHS, type Tool } from './Toolbar';

/** How close, in screen pixels, the pointer must be to grab ink or a handle. */
const REACH = 8;

type Drag =
  /** `points` collects the pointer's path, for the freehand tools. */
  | { kind: 'draw'; from: Point; points: Point[] }
  | { kind: 'move'; id: number; from: Point }
  | { kind: 'resize'; id: number; handle: string };

/** The edit that dragging to `to` stands for. */
function dragCommand(drag: Drag, to: Point, tool: Tool, style: Style): Command | null {
  switch (drag.kind) {
    case 'draw':
      switch (tool) {
        case 'select':
        case 'text':
          return null;
        case 'pen':
        case 'highlighter':
          return { type: 'add', annotation: { kind: tool, style, points: [...drag.points, to] } };
        case 'marker':
          return { type: 'add', annotation: { kind: tool, style, at: to } };
        case 'crop':
          return { type: 'crop', from: drag.from, to };
        default:
          return { type: 'add', annotation: { kind: tool, style, from: drag.from, to } };
      }
    case 'move':
      return { type: 'move', id: drag.id, dx: to.x - drag.from.x, dy: to.y - drag.from.y };
    case 'resize':
      return { type: 'resize', id: drag.id, handle: drag.handle, to };
  }
}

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
}

export function useAnnotating({
  id,
  current,
  documentOf,
  write: writeTo,
  initialTool = 'select',
  keys = true,
  remember = () => {},
}: Options) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<Tool>(initialTool);
  const [style, setStyle] = useState<Style>({ color: COLORS[0][1], width: WIDTHS[2], fontSize: 24 });
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [preview, setPreview] = useState<Command | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  // While dragging, the edit is shown but not yet part of the history.
  // A crop is only outlined: applying it would move the picture from under the pointer.
  const shown = current && preview && preview.type !== 'crop' ? apply(current, preview) : current;
  const added = preview?.type === 'add' && shown !== current ? shown?.annotations.at(-1) : null;
  const shownId = added && staysSelected(added.kind) ? added.id : selectedId;
  const selected = shown?.annotations.find((a) => a.id === shownId);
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
    paint(canvas.current, composite({ ...shown, annotations }));
    if (selected && selected.id !== draft?.id) {
      markSelection(canvas.current, handlesOf(selected), origin);
    }
    if (preview?.type === 'crop') markRegion(canvas.current, preview.from, preview.to, origin);
  }, [current, preview, selectedId, draft?.id]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // The text box keeps its own delete and undo.
      if (event.target instanceof HTMLTextAreaElement) return;
      if (!keys) return;
      const command = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      if (command && key === 'z') step(event.shiftKey ? redo : undo);
      else if (event.ctrlKey && key === 'y') step(redo);
      else if (key === 'delete' || key === 'backspace') remove();
      else return;
      event.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function step(travel: (document: AnnotationDocument) => AnnotationDocument) {
    if (!current || drag) return;
    const next = travel(current);
    write(next);
    if (!next.annotations.some((a) => a.id === selectedId)) setSelectedId(null);
  }

  function remove() {
    if (!current || drag || selectedId === null) return;
    write(apply(current, { type: 'delete', id: selectedId }));
    setSelectedId(null);
  }

  function restyle(change: Partial<Style>) {
    setStyle({ ...style, ...change });
    remember({ ...style, ...change });
    if (current && selectedId !== null) {
      write(apply(current, { type: 'restyle', id: selectedId, style: change }));
    }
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

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    // A press outside the text box only commits it, by taking its focus.
    if (event.button !== 0 || !current || draft) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const { toImage, scale } = viewOf(event.currentTarget, origin);
    const point = toImage(event);
    const reach = REACH / scale;
    const handle =
      selected &&
      handlesOf(selected).find((h) => Math.hypot(h.at.x - point.x, h.at.y - point.y) <= reach);
    // With the text tool a press on text edits it, even next to a handle.
    if (selected && handle && !(tool === 'text' && selected.kind === 'text')) {
      setDrag({ kind: 'resize', id: selected.id, handle: handle.id });
    } else if (tool === 'select') {
      const hit = annotationAt(current, point, reach);
      select(hit);
      if (hit) setDrag({ kind: 'move', id: hit.id, from: point });
    } else {
      setSelectedId(null);
      setDrag({ kind: 'draw', from: point, points: [point] });
    }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drag) return;
    const point = viewOf(event.currentTarget, origin).toImage(event);
    setPreview(dragCommand(drag, point, tool, style));
    if (drag.kind === 'draw') drag.points.push(point);
  }

  function onPointerUp(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drag || !current) return;
    const view = viewOf(event.currentTarget, origin);
    const point = view.toImage(event);
    const command = dragCommand(drag, point, tool, style);
    setDrag(null);
    setPreview(null);
    // The text box opens on release: opened on press, the press would take its focus.
    if (drag.kind === 'draw' && tool === 'text') {
      openText(view, point, annotationAt(current, point, REACH / view.scale));
      return;
    }
    if (!command) return;
    const next = apply(current, command);
    if (next === current) return;
    write(next);
    if (command.type === 'crop') {
      // The handles of what was selected may now be out of sight.
      setSelectedId(null);
      setTool('select');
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
      onTool: setTool,
      style,
      onStyle: restyle,
      onDelete: selected ? remove : null,
      onUndo: current && current.past.length > 0 ? () => step(undo) : null,
      onRedo: current && current.future.length > 0 ? () => step(redo) : null,
    },
    canvas: {
      ref: canvas,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onDoubleClick,
      onPointerCancel: () => {
        setDrag(null);
        setPreview(null);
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
