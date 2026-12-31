import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { useT } from '../i18n';
import { parseSettings, type Modifier, type Settings } from '../settings/settings';
import { useFollowLanguage } from '../settings/useFollowLanguage';
import { paint } from '../ui/paint';
import type { CaptureMode, PixelImage, PixelsApi } from '../ipc/pixels';
import { AimGuides } from './AimGuides';
import { CaptureToolbar } from './CaptureToolbar';
import { destination, modifiersOf, type CaptureDestination } from './destination';
import { besideSelection, boxOf } from './placement';
import { cropImage, rectBetween, type PixelRect, type Point } from './selection';
import { useAim } from './useAim';
import { useWindowUnder } from './useWindowUnder';

/**
 * The frozen frame covering one screen. Selects a dragged region or a clicked window;
 * Space switches between the two. The modifiers held on release decide where it goes.
 */
export function Overlay({ api }: { api: PixelsApi }) {
  const t = useT();
  useFollowLanguage(api);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState<PixelImage | null>(null);
  const { aim, setAim, aimAt } = useAim(frame);
  /** The corner where the drag began, in image pixels. */
  const [start, setStart] = useState<Point | null>(null);
  const [mode, setMode] = useState<CaptureMode>('region');
  const hovered = useWindowUnder(api, mode === 'window' && frame ? (aim?.at ?? null) : null);
  /** As the file was when this screen was frozen. */
  const [settings, setSettings] = useState<Settings | null>(null);
  /** The modifiers of the shortcut that froze the screen. */
  const hotkey = useRef<Modifier[]>([]);
  /** The selection the toolbar is for. */
  const [taken, setTaken] = useState<PixelRect | null>(null);
  /** A full screen capture to finish once its frame is painted. */
  const unfinished = useRef<CaptureDestination | null>(null);

  /** Counts captures, so a frame that arrives after a newer capture began is dropped. */
  const capture = useRef(0);

  useEffect(() => {
    function reset() {
      capture.current += 1;
      setStart(null);
      setFrame(null);
      setTaken(null);
      setAim(null);
      unfinished.current = null;
    }
    // An unreadable file gives the defaults.
    const load = async () =>
      parseSettings(await api.loadSettings().catch(() => null), api.platform);
    const unsubscribe = api.onCaptureFrozen(async (cursor, next, modifiers) => {
      reset();
      const mine = capture.current;
      setMode(next);
      // The other screens get a crosshair once the pointer comes over them.
      setAim(cursor && { at: cursor, nudge: { x: 0, y: 0 } });
      hotkey.current = modifiers;
      const [frozen, loaded] = await Promise.all([api.frozenFrame(), load()]);
      if (capture.current !== mine) return;
      setSettings(loaded);
      setFrame(frozen);
    });
    const unsubscribeScreen = api.onScreenFrozen(async (modifiers, held) => {
      reset();
      const mine = capture.current;
      const loaded = await load();
      if (capture.current !== mine) return;
      const to = destination(held, modifiers, loaded.destinationModifiers);
      // Without a toolbar there is nothing to see, so the overlay never comes up.
      if (to.show !== 'toolbar') return void api.finishSelection(null, to);
      const frozen = await api.frozenFrame();
      if (!frozen || capture.current !== mine) return;
      unfinished.current = to;
      setSettings(loaded);
      setTaken({ x: 0, y: 0, width: frozen.width, height: frozen.height });
      setFrame(frozen);
    });
    const unsubscribeHidden = api.onOverlayHidden(reset);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        void api.cancelCapture();
        reset();
      }
      if (event.code === 'Space' && !event.repeat) {
        setStart(null);
        setMode((current) => (current === 'region' ? 'window' : 'region'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      void unsubscribe.then((stop) => stop());
      void unsubscribeScreen.then((stop) => stop());
      void unsubscribeHidden.then((stop) => stop());
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [api]);

  useEffect(() => {
    if (!frame || !canvas.current) return;
    paint(canvas.current, frame);
    const to = unfinished.current;
    unfinished.current = null;
    // Finishing with a toolbar shows the overlay too.
    void (to ? api.finishSelection(null, to) : api.revealOverlay());
  }, [api, frame]);

  // macOS reports a Ctrl click as the secondary button.
  const primary = (event: PointerEvent) =>
    event.button === 0 || (api.platform === 'macos' && event.button === 2 && event.ctrlKey);

  function send(rect: PixelRect, held: Modifier[]) {
    const to = destination(held, hotkey.current, settings!.destinationModifiers);
    if (to.show === 'toolbar') setTaken(rect);
    void api.finishSelection(rect, to);
  }

  async function finishWindow(event: PointerEvent) {
    if (!primary(event) || !frame) return;
    const held = modifiersOf(event);
    const found = await api.windowAt(aimAt(event, frame).at);
    if (found) send(found, held);
  }

  function finish(event: PointerEvent) {
    if (taken) return;
    if (mode === 'window') return void finishWindow(event);
    if (!start || !frame) return;
    const rect = rectBetween(start, aimAt(event, frame).at);
    setStart(null);
    if (rect.width > 0 && rect.height > 0) send(rect, modifiersOf(event));
  }

  const picked =
    taken ?? (mode === 'window' ? hovered : start && aim ? rectBetween(start, aim.at) : null);
  const captured = useMemo(() => frame && taken && cropImage(frame, taken), [frame, taken]);

  function chooseFolder(saveFolder: string | null) {
    setSettings((current) => current && { ...current, saveFolder });
    void api.setSaveFolder(saveFolder);
  }

  function close() {
    setTaken(null);
    setFrame(null);
    void api.cancelCapture();
  }

  return (
    <div
      className={taken ? 'overlay taken' : mode === 'window' ? 'overlay window-mode' : 'overlay'}
      aria-label={t('overlay.selection')}
      onPointerDown={(event) => {
        if (!primary(event) || !frame || taken) return;
        const next = aimAt(event, frame);
        setAim(next);
        if (mode === 'region') setStart(next.at);
      }}
      onPointerMove={(event) => {
        if (frame && !taken) setAim(aimAt(event, frame));
      }}
      onPointerUp={finish}
      // Off to another screen; a drag under way stays here until it is released.
      onPointerLeave={() => {
        if (!start && !taken) setAim(null);
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <canvas ref={canvas} />
      {frame && picked && (
        <div
          className="selection"
          data-testid={mode === 'window' ? 'window-highlight' : undefined}
          style={boxOf(picked, frame)}
        />
      )}
      {mode === 'region' && !taken && frame && aim && (
        <AimGuides frame={frame} at={aim.at} picked={picked} />
      )}
      {frame && taken && captured && settings && (
        <CaptureToolbar
          api={api}
          image={captured}
          settings={settings}
          style={besideSelection(taken, frame)}
          onSaveFolder={chooseFolder}
          onClose={close}
        />
      )}
    </div>
  );
}
