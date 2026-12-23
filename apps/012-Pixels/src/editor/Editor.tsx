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
  isSaved,
  markSaved,
  redo,
  undo,
  type Annotation,
  type AnnotationDocument,
  type Command,
  type Point,
  type Style,
} from '../annotation/document';
import { useT, type Message } from '../i18n';
import type { PixelImage, PixelsApi } from '../ipc/pixels';
import { SettingsDialog } from '../settings/SettingsDialog';
import { useSettings } from '../settings/useSettings';
import { paint } from '../ui/paint';
import { ScreenPermissionGuide } from './ScreenPermissionGuide';
import { markRegion, markSelection, viewOf } from './canvasView';
import { decodeImage } from './decodeImage';
import { OutputBar } from './OutputBar';
import { ConfirmDialog } from './ConfirmDialog';
import { Palette } from './Palette';
import { TabBar } from './TabBar';
import {
  activeTab,
  closeTab,
  importImages,
  NO_TABS,
  openBlankTab,
  openTab,
  selectTab,
  unsavedCount,
  updateTab,
} from './tabs';
import { TextBox } from './TextBox';
import { COLORS, Toolbar, WIDTHS, type Tool } from './Toolbar';
import { useImport } from './useImport';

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
  /** The tab it is being written in. */
  tabId: number;
  id: number | null;
  at: Point;
  value: string;
  style: Style;
  screen: { left: number; top: number; scale: number };
}

/** Whether what was just drawn stays selected: not where the next one may start on top of it. */
const staysSelected = (kind: Annotation['kind']) =>
  kind !== 'pen' && kind !== 'highlighter' && kind !== 'marker';

interface Props {
  api: PixelsApi;
  /** Reads an image file; tests stand in for the webview's decoders. */
  decode?: (file: File) => Promise<PixelImage>;
}

export function Editor({ api, decode = decodeImage }: Props) {
  const t = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [tabs, setTabs] = useState(NO_TABS);
  const tab = activeTab(tabs);
  const current = tab?.document ?? null;
  const [confirming, setConfirming] = useState<{ close: number } | 'quit' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [importFailure, setImportFailure] = useState<Message | null>(null);
  // Decoding takes a while: what follows it must see the tabs of that moment.
  const latestTabs = useRef(tabs);
  latestTabs.current = tabs;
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
  const unsaved = unsavedCount(tabs);

  /** Replaces the document of the tab in view. */
  function setCurrent(next: AnnotationDocument) {
    if (tab) setTabs((now) => updateTab(now, tab.id, () => next));
  }

  useEffect(() => {
    async function load() {
      // Several images may be waiting, and each gets its own tab.
      for (let image = await api.takeImage(); image; image = await api.takeImage()) {
        const document = createDocument(image);
        setTabs((now) => openTab(now, document));
        setFailure(null);
        setImportFailure(null);
        setNeedsPermission(false);
      }
    }
    const subscriptions = [
      api.onImageAdded(load),
      api.onCaptureFailed(setFailure),
      api.onScreenPermissionRequired(() => setNeedsPermission(true)),
      api.onQuitRequested(() => {
        // The palette would otherwise lie over the question.
        setShowPalette(false);
        setConfirming('quit');
      }),
      api.onOpenSettings(() => {
        setShowPalette(false);
        setShowSettings(true);
      }),
      api.onSaveFolderChosen((saveFolder) => update({ saveFolder })),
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

  // What belongs to the tab just left goes with it: the text is kept, the rest dropped.
  useEffect(() => {
    if (draft && draft.tabId !== tabs.activeId) commitText();
    setSelectedId(null);
    setDrag(null);
    setPreview(null);
  }, [tabs.activeId]);

  useEffect(() => {
    void api.setUnsaved(unsaved > 0);
  }, [api, unsaved > 0]);

  // Everything may have been saved since the app asked.
  useEffect(() => {
    if (confirming === 'quit' && unsaved === 0) void api.quit();
  }, [confirming, unsaved]);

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
      if (confirming || showSettings || showPalette) return;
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

  /**
   * Imports the files into the tab `target` (`null` for a new one), or, if `target` is
   * `'each'`, each into a tab of its own.
   */
  async function importFiles(files: File[], target: number | null | 'each', centre?: Point) {
    setImportFailure(null);
    const results = await Promise.allSettled(files.map((file) => decode(file)));
    const images = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    const unread = files.filter((_, i) => results[i].status === 'rejected').map((f) => f.name);
    if (unread.length > 0) {
      setImportFailure(['import.unreadable', { name: unread.join(', ') }]);
    }
    if (images.length === 0) return;
    if (target === 'each') {
      for (const image of images) {
        setTabs((now) => importImages(now, null, [image], style));
      }
      return;
    }
    const before = latestTabs.current;
    setTabs((now) => importImages(now, target, images, style, centre));
    // A new layer is left selected, ready to be placed.
    const after = activeTab(importImages(before, target, images, style, centre))?.document;
    const added = after?.annotations.at(-1);
    if (added && target === before.activeId) {
      setTool('select');
      setSelectedId(added.id);
    }
  }

  const blocked = () => !!confirming || showSettings || showPalette;

  useImport({
    onPaste(files) {
      if (blocked()) return;
      if (files.length === 0) setImportFailure(['import.noImage']);
      else void importFiles(files, tabs.activeId);
    },
    onDrop(files, target, at) {
      if (blocked()) return;
      if (target.closest('.tabs')) return void importFiles(files, 'each');
      const centre =
        target === canvas.current ? viewOf(canvas.current, origin).toImage(at) : undefined;
      void importFiles(files, tabs.activeId, centre);
    },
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
    // A picture has no style to show in the toolbar.
    if (annotation && annotation.kind !== 'image') setStyle(annotation.style);
  }

  function openText(view: ReturnType<typeof viewOf>, at: Point, hit?: Annotation) {
    const existing = hit?.kind === 'text' ? hit : null;
    if (existing) select(existing);
    else setSelectedId(null);
    const corner = view.toScreen(existing?.at ?? at);
    setDraft({
      tabId: tab!.id,
      id: existing?.id ?? null,
      at: existing?.at ?? at,
      value: existing?.text ?? '',
      style: existing?.style ?? style,
      screen: { left: corner.x, top: corner.y, scale: view.scale },
    });
  }

  function commitText() {
    const document = tabs.tabs.find((t) => t.id === draft?.tabId)?.document;
    if (!draft || !document) return;
    setDraft(null);
    const { tabId, id, at, value } = draft;
    const write = (next: AnnotationDocument) => setTabs((now) => updateTab(now, tabId, () => next));
    const inView = tabId === tabs.activeId;
    if (id === null) {
      const annotation = { kind: 'text', style: draft.style, at, text: value } as const;
      const next = apply(document, { type: 'add', annotation });
      write(next);
      if (next !== document) {
        if (inView) setSelectedId(next.annotations.at(-1)!.id);
        update({ style: draft.style });
      }
    } else if (value.trim() === '') {
      write(apply(document, { type: 'delete', id }));
      if (inView) setSelectedId(null);
    } else {
      write(apply(document, { type: 'retext', id, text: value }));
    }
  }

  function requestClose(id: number) {
    const closing = tabs.tabs.find((t) => t.id === id)!;
    if (!closing.document || isSaved(closing.document)) setTabs((now) => closeTab(now, id));
    else setConfirming({ close: id });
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
      const resized = next.annotations.find((a) => a.id === command.id)!;
      if (resized.kind === 'image') return;
      setStyle(resized.style);
      update({ style: resized.style });
    }
  }

  return (
    <main className="editor">
      {failure && <p role="alert">{t('editor.captureFailed', { reason: failure })}</p>}
      {importFailure && <p role="alert">{t(...importFailure)}</p>}
      {needsPermission && (
        <ScreenPermissionGuide onOpenSettings={() => void api.openScreenRecordingSettings()} />
      )}
      <TabBar
        tabs={tabs.tabs}
        activeId={tabs.activeId}
        onSelect={(id) => setTabs((now) => selectTab(now, id))}
        onClose={requestClose}
        onNew={() => setTabs(openBlankTab)}
      />
      {confirming === 'quit' && unsaved > 0 && (
        <ConfirmDialog
          message={t('confirm.quitMessage', { count: unsaved })}
          action={t('confirm.quit')}
          onConfirm={() => void api.quit()}
          onCancel={() => setConfirming(null)}
        />
      )}
      {confirming && confirming !== 'quit' && (
        <ConfirmDialog
          message={t('confirm.closeMessage', {
            title: t('tabs.title', { number: confirming.close }),
          })}
          action={t('confirm.close')}
          onConfirm={() => {
            setTabs((now) => closeTab(now, confirming.close));
            setConfirming(null);
          }}
          onCancel={() => setConfirming(null)}
        />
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
              // Another tab may be in view by the time the file is written.
              onSaved={(written) =>
                setTabs((now) => {
                  const of = now.tabs.find((t) => t.document?.base === written.base);
                  return of ? updateTab(now, of.id, (d) => markSaved(d, written)) : now;
                })
              }
            />
          )}
          <canvas
            ref={canvas}
            aria-label={t('editor.canvas')}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onDoubleClick={onDoubleClick}
            onPointerCancel={() => {
              setDrag(null);
              setPreview(null);
            }}
          />
          {draft?.tabId === tabs.activeId && (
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
        !needsPermission && (
          <p>
            {tab
              ? t('editor.blankTab', { keys: api.platform === 'macos' ? 'Cmd+V' : 'Ctrl+V' })
              : t('editor.noCapture')}
          </p>
        )
      )}
      {settings && (
        <button type="button" className="open-palette" onClick={() => setShowPalette(true)}>
          {t('palette.title')}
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
