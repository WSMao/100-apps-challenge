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
  createDocument,
  frameOf,
  handlesOf,
  markSaved,
  redo,
  undo,
  type Annotation,
  type AnnotationDocument,
  type Command,
  type Point,
  type Style,
} from '../annotation/document';
import type { PixelsApi } from '../ipc/pixels';
import { SettingsDialog } from '../settings/SettingsDialog';
import { useSettings } from '../settings/useSettings';
import { paint } from '../ui/paint';
import { ScreenPermissionGuide } from './ScreenPermissionGuide';
import { markRegion, markSelection, viewOf } from './canvasView';
import { OutputBar } from './OutputBar';
import { Palette } from './Palette';
import { TextBox } from './TextBox';
import { COLORS, Toolbar, WIDTHS, type Tool } from './Toolbar';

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
  id: number | null;
  at: Point;
  value: string;
  style: Style;
  screen: { left: number; top: number; scale: number };
}

/** Whether what was just drawn stays selected: not where the next one may start on top of it. */
const staysSelected = (kind: Annotation['kind']) =>
  kind !== 'pen' && kind !== 'highlighter' && kind !== 'marker';

export function Editor({ api }: { api: PixelsApi }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [current, setCurrent] = useState<AnnotationDocument | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [style, setStyle] = useState<Style>({ color: COLORS[0][1], width: WIDTHS[2], fontSize: 24 });
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [preview, setPreview] = useState<Command | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const preferences = useSettings(api);
  const { settings, update } = preferences;
  const lastStyle = settings?.style;

  // The style last drawn with, once the file is read.
  useEffect(() => {
    if (lastStyle) setStyle(lastStyle);
  }, [lastStyle === undefined]);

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

  const [needsPermission, setNeedsPermission] = useState(false);

  useEffect(() => {
    async function load() {
      const image = await api.capturedImage();
      if (!image) return;
      setCurrent(createDocument(image));
      setSelectedId(null);
      setDrag(null);
      setPreview(null);
      setDraft(null);
      setFailure(null);
      setNeedsPermission(false);
    }
    const subscriptions = [
      api.onCaptureCompleted(load),
      api.onCaptureFailed(setFailure),
      api.onScreenPermissionRequired(() => setNeedsPermission(true)),
      api.onOpenSettings(() => {
        setShowPalette(false);
        setShowSettings(true);
      }),
      api.onColorPicked((color) => {
        update(({ palette }) => ({ palette: [color, ...palette.filter((c) => c !== color)] }));
        setShowSettings(false);
        setShowPalette(true);
      }),
    ];
    void load();
    return () => {
      for (const subscription of subscriptions) void subscription.then((stop) => stop());
    };
  }, [api, update]);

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
      if (showSettings || showPalette) return;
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
    setCurrent(next);
    if (!next.annotations.some((a) => a.id === selectedId)) setSelectedId(null);
  }

  function remove() {
    if (!current || drag || selectedId === null) return;
    setCurrent(apply(current, { type: 'delete', id: selectedId }));
    setSelectedId(null);
  }

  function restyle(change: Partial<Style>) {
    setStyle({ ...style, ...change });
    update({ style: { ...style, ...change } });
    if (current && selectedId !== null) {
      setCurrent(apply(current, { type: 'restyle', id: selectedId, style: change }));
    }
  }

  function select(annotation: Annotation | undefined) {
    setSelectedId(annotation?.id ?? null);
    if (annotation) setStyle(annotation.style);
  }

  function openText(view: ReturnType<typeof viewOf>, at: Point, hit?: Annotation) {
    const existing = hit?.kind === 'text' ? hit : null;
    if (existing) select(existing);
    else setSelectedId(null);
    const corner = view.toScreen(existing?.at ?? at);
    setDraft({
      id: existing?.id ?? null,
      at: existing?.at ?? at,
      value: existing?.text ?? '',
      style: existing?.style ?? style,
      screen: { left: corner.x, top: corner.y, scale: view.scale },
    });
  }

  function commitText() {
    if (!current || !draft) return;
    setDraft(null);
    const { id, at, value } = draft;
    if (id === null) {
      const annotation = { kind: 'text', style: draft.style, at, text: value } as const;
      const next = apply(current, { type: 'add', annotation });
      setCurrent(next);
      if (next !== current) {
        setSelectedId(next.annotations.at(-1)!.id);
        update({ style: draft.style });
      }
    } else if (value.trim() === '') {
      setCurrent(apply(current, { type: 'delete', id }));
      setSelectedId(null);
    } else {
      setCurrent(apply(current, { type: 'retext', id, text: value }));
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
    setCurrent(next);
    if (command.type === 'crop') {
      // The handles of what was selected may now be out of sight.
      setSelectedId(null);
      setTool('select');
    } else if (command.type === 'add') {
      const { id, kind } = next.annotations.at(-1)!;
      if (staysSelected(kind)) setSelectedId(id);
      // Selecting an annotation takes its style, so drawing can be what changes it.
      update({ style });
    } else if (command.type === 'resize') {
      // Dragging a corner of a text or marker changes its font size.
      const resized = next.annotations.find((a) => a.id === command.id)!.style;
      setStyle(resized);
      update({ style: resized });
    }
  }

  return (
    <main className="editor">
      {failure && <p role="alert">截圖失敗：{failure}</p>}
      {needsPermission && (
        <ScreenPermissionGuide onOpenSettings={() => void api.openScreenRecordingSettings()} />
      )}
      {current ? (
        <>
          <Toolbar
            tool={tool}
            onTool={setTool}
            style={style}
            onStyle={restyle}
            onDelete={selected ? remove : null}
            onUndo={current.past.length > 0 ? () => step(undo) : null}
            onRedo={current.future.length > 0 ? () => step(redo) : null}
          />
          {/* Not before the file is read, which says where to save. */}
          {settings && (
            <OutputBar
              api={api}
              document={current}
              settings={settings}
              // A new capture may have replaced the document while the file was written.
              onSaved={(written) =>
                setCurrent((now) => (now?.base === written.base ? markSaved(now, written) : now))
              }
            />
          )}
          <canvas
            ref={canvas}
            aria-label="截圖"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onDoubleClick={onDoubleClick}
            onPointerCancel={() => {
              setDrag(null);
              setPreview(null);
            }}
          />
          {draft && (
            <TextBox
              value={draft.value}
              style={draft.style}
              {...draft.screen}
              onChange={(value) => setDraft({ ...draft, value })}
              onCommit={commitText}
              onCancel={() => setDraft(null)}
            />
          )}
        </>
      ) : (
        !needsPermission && <p>尚無截圖</p>
      )}
      {settings && (
        <button type="button" className="open-palette" onClick={() => setShowPalette(true)}>
          調色盤
        </button>
      )}
      {showPalette && settings && (
        <Palette
          api={api}
          colors={settings.palette}
          onDelete={(color) =>
            update(({ palette }) => ({ palette: palette.filter((c) => c !== color) }))
          }
          onClose={() => setShowPalette(false)}
        />
      )}
      {showSettings && settings && (
        <SettingsDialog
          {...preferences}
          settings={settings}
          api={api}
          onClose={() => setShowSettings(false)}
        />
      )}
    </main>
  );
}
