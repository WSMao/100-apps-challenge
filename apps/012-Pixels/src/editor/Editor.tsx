import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  annotationAt,
  apply,
  composite,
  createDocument,
  handlesOf,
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
import { markSelection, viewOf } from './canvasView';
import { COLORS, Toolbar, WIDTHS, type Tool } from './Toolbar';

/** How close, in screen pixels, the pointer must be to grab ink or a handle. */
const REACH = 8;

type Drag =
  | { kind: 'draw'; from: Point }
  | { kind: 'move'; id: number; from: Point }
  | { kind: 'resize'; id: number; handle: string };

/** The edit that dragging to `to` stands for. */
function dragCommand(drag: Drag, to: Point, tool: Tool, style: Style): Command | null {
  switch (drag.kind) {
    case 'draw':
      if (tool === 'select') return null;
      return { type: 'add', annotation: { kind: tool, style, from: drag.from, to } };
    case 'move':
      return { type: 'move', id: drag.id, dx: to.x - drag.from.x, dy: to.y - drag.from.y };
    case 'resize':
      return { type: 'resize', id: drag.id, handle: drag.handle, to };
  }
}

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
  const preferences = useSettings(api);
  const { settings, update } = preferences;
  const lastStyle = settings?.style;

  // The style last drawn with, once the file is read.
  useEffect(() => {
    if (lastStyle) setStyle(lastStyle);
  }, [lastStyle === undefined]);

  // While dragging, the edit is shown but not yet part of the history.
  const shown = current && preview ? apply(current, preview) : current;
  const shownId =
    preview?.type === 'add' && shown !== current ? shown?.annotations.at(-1)?.id : selectedId;
  const selected = shown?.annotations.find((a) => a.id === shownId);

  const [needsPermission, setNeedsPermission] = useState(false);

  useEffect(() => {
    async function load() {
      const image = await api.capturedImage();
      if (!image) return;
      setCurrent(createDocument(image));
      setSelectedId(null);
      setDrag(null);
      setPreview(null);
      setFailure(null);
      setNeedsPermission(false);
    }
    const subscriptions = [
      api.onCaptureCompleted(load),
      api.onCaptureFailed(setFailure),
      api.onScreenPermissionRequired(() => setNeedsPermission(true)),
      api.onOpenSettings(() => setShowSettings(true)),
    ];
    void load();
    return () => {
      for (const subscription of subscriptions) void subscription.then((stop) => stop());
    };
  }, [api]);

  // `shown` is a new object on every preview render; these two identify what it holds.
  useEffect(() => {
    if (!shown || !canvas.current) return;
    paint(canvas.current, composite(shown));
    if (selected) markSelection(canvas.current, handlesOf(selected));
  }, [current, preview, selectedId]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (showSettings) return;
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

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0 || !current) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const { toImage, scale } = viewOf(event.currentTarget);
    const point = toImage(event);
    const reach = REACH / scale;
    const handle =
      selected &&
      handlesOf(selected).find((h) => Math.hypot(h.at.x - point.x, h.at.y - point.y) <= reach);
    if (selected && handle) {
      setDrag({ kind: 'resize', id: selected.id, handle: handle.id });
    } else if (tool === 'select') {
      const hit = annotationAt(current, point, reach);
      select(hit);
      if (hit) setDrag({ kind: 'move', id: hit.id, from: point });
    } else {
      setSelectedId(null);
      setDrag({ kind: 'draw', from: point });
    }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drag) return;
    setPreview(dragCommand(drag, viewOf(event.currentTarget).toImage(event), tool, style));
  }

  function onPointerUp(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drag || !current) return;
    const command = dragCommand(drag, viewOf(event.currentTarget).toImage(event), tool, style);
    setDrag(null);
    setPreview(null);
    if (!command) return;
    const next = apply(current, command);
    setCurrent(next);
    if (command.type === 'add' && next !== current) {
      setSelectedId(next.annotations.at(-1)!.id);
      // Selecting an annotation takes its style, so drawing can be what changes it.
      update({ style });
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
          <canvas
            ref={canvas}
            aria-label="截圖"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => {
              setDrag(null);
              setPreview(null);
            }}
          />
        </>
      ) : (
        !needsPermission && <p>尚無截圖</p>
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
