import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { useT } from '../i18n';
import { parseSettings, type Modifier, type Settings } from '../settings/settings';
import { useFollowLanguage } from '../settings/useFollowLanguage';
import { Magnifier } from '../ui/Magnifier';
import { paint } from '../ui/paint';
import type { CaptureMode, PixelImage, PixelsApi } from '../ipc/pixels';
import { CaptureToolbar } from './CaptureToolbar';
import { destination, type CaptureDestination } from './destination';
import {
  clampToImage,
  cropImage,
  rectBetween,
  toImagePoint,
  type PixelRect,
  type Point,
  type Size,
} from './selection';

/** Where the selection cursor is, in image pixels. */
interface Aim {
  at: Point;
  /** How far the arrow keys have moved it away from the pointer. */
  nudge: Point;
}

const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

const heldBy = (event: PointerEvent): Modifier[] => {
  const held = { ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, meta: event.metaKey };
  return (Object.keys(held) as Modifier[]).filter((modifier) => held[modifier]);
};

/** Beside the selection: below it if there is room, else just inside its bottom edge. */
function besideSelection(rect: PixelRect, frame: Size) {
  const bottom = rect.y + rect.height;
  const fromLeft = rect.x + rect.width < frame.width / 2;
  const inside = bottom > frame.height * 0.9;
  return {
    left: percent(fromLeft ? rect.x : rect.x + rect.width, frame.width),
    top: percent(bottom, frame.height),
    transform: `translate(${fromLeft ? '0' : '-100%'}, ${inside ? 'calc(-100% - 8px)' : '8px'})`,
  };
}

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

/**
 * The frozen frame covering one screen. Selects a dragged region or a clicked window;
 * Space switches between the two. The modifiers held on release decide where it goes.
 */
export function Overlay({ api }: { api: PixelsApi }) {
  const t = useT();
  useFollowLanguage(api);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState<PixelImage | null>(null);
  const [aim, setAim] = useState<Aim | null>(null);
  /** The corner where the drag began, in image pixels. */
  const [start, setStart] = useState<Point | null>(null);
  const [mode, setMode] = useState<CaptureMode>('region');
  const [hovered, setHovered] = useState<PixelRect | null>(null);
  /** As the file was when this screen was frozen. */
  const [settings, setSettings] = useState<Settings | null>(null);
  /** The modifiers of the shortcut that froze the screen. */
  const hotkey = useRef<Modifier[]>([]);
  /** The selection the toolbar is for. */
  const [taken, setTaken] = useState<PixelRect | null>(null);
  /** A full screen capture to finish once its frame is painted. */
  const unfinished = useRef<CaptureDestination | null>(null);

  useEffect(() => {
    function reset() {
      setStart(null);
      setHovered(null);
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
      setMode(next);
      setAim({ at: cursor, nudge: { x: 0, y: 0 } });
      hotkey.current = modifiers;
      const [frozen, loaded] = await Promise.all([api.frozenFrame(), load()]);
      setSettings(loaded);
      setFrame(frozen);
    });
    const unsubscribeScreen = api.onScreenFrozen(async (modifiers, held) => {
      reset();
      const loaded = await load();
      const to = destination(held, modifiers, loaded.destinationModifiers);
      // Without a toolbar there is nothing to see, so the overlay never comes up.
      if (to.show !== 'toolbar') return void api.finishSelection(null, to);
      const frozen = await api.frozenFrame();
      if (!frozen) return;
      unfinished.current = to;
      setSettings(loaded);
      setTaken({ x: 0, y: 0, width: frozen.width, height: frozen.height });
      setFrame(frozen);
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        void api.cancelCapture();
        reset();
      }
      if (event.code === 'Space' && !event.repeat) {
        setStart(null);
        setHovered(null);
        setMode((current) => (current === 'region' ? 'window' : 'region'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      void unsubscribe.then((stop) => stop());
      void unsubscribeScreen.then((stop) => stop());
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [api]);

  useEffect(() => {
    if (!frame) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const step = ARROWS[event.key];
      if (!step) return;
      event.preventDefault();
      setAim((aim) => {
        if (!aim) return aim;
        const at = clampToImage({ x: aim.at.x + step.x, y: aim.at.y + step.y }, frame);
        // Count only the distance actually moved, so presses against an edge are not banked.
        const nudge = { x: aim.nudge.x + at.x - aim.at.x, y: aim.nudge.y + at.y - aim.at.y };
        return { at, nudge };
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [frame]);

  useEffect(() => {
    if (!frame || !canvas.current) return;
    paint(canvas.current, frame);
    const to = unfinished.current;
    unfinished.current = null;
    // Finishing with a toolbar shows the overlay too.
    void (to ? api.finishSelection(null, to) : api.revealOverlay());
  }, [api, frame]);

  useEffect(() => {
    if (mode !== 'window' || !aim || !frame) return;
    let stale = false;
    void api.windowAt(aim.at).then((found) => {
      if (!stale) setHovered(found);
    });
    return () => {
      stale = true;
    };
  }, [api, mode, aim, frame]);

  function aimAt(event: PointerEvent, image: Size): Aim {
    const nudge = aim?.nudge ?? { x: 0, y: 0 };
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const pointer = toImagePoint({ x: event.clientX, y: event.clientY }, viewport, image);
    return { at: clampToImage({ x: pointer.x + nudge.x, y: pointer.y + nudge.y }, image), nudge };
  }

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
    const held = heldBy(event);
    const found = await api.windowAt(aimAt(event, frame).at);
    if (found) send(found, held);
  }

  function finish(event: PointerEvent) {
    if (taken) return;
    if (mode === 'window') return void finishWindow(event);
    if (!start || !frame) return;
    const rect = rectBetween(start, aimAt(event, frame).at);
    setStart(null);
    if (rect.width > 0 && rect.height > 0) send(rect, heldBy(event));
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
      className={mode === 'window' || taken ? 'overlay picking-window' : 'overlay'}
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
      onContextMenu={(event) => event.preventDefault()}
    >
      <canvas ref={canvas} />
      {frame && picked && (
        <div
          className="selection"
          data-testid={mode === 'window' ? 'window-highlight' : undefined}
          style={{
            left: percent(picked.x, frame.width),
            top: percent(picked.y, frame.height),
            width: percent(picked.width, frame.width),
            height: percent(picked.height, frame.height),
          }}
        />
      )}
      {mode === 'region' && !taken && frame && aim && (
        <>
          <div
            className="guide guide-vertical"
            data-testid="guide-vertical"
            style={{ left: percent(aim.at.x, frame.width) }}
          />
          <div
            className="guide guide-horizontal"
            data-testid="guide-horizontal"
            style={{ top: percent(aim.at.y, frame.height) }}
          />
          <div
            className="loupe"
            style={{
              left: percent(aim.at.x, frame.width),
              top: percent(aim.at.y, frame.height),
              // Beside the cursor, on the other side near the right and bottom edges.
              transform: `translate(${aim.at.x > frame.width * 0.75 ? 'calc(-100% - 16px)' : '16px'}, ${
                aim.at.y > frame.height * 0.7 ? 'calc(-100% - 16px)' : '16px'
              })`,
            }}
          >
            <Magnifier image={frame} pixel={aim.at} />
            {picked && (
              <div className="selection-size">
                {picked.width} × {picked.height}
              </div>
            )}
          </div>
        </>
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
