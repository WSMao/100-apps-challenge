import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useT } from '../i18n';
import { useFollowLanguage } from '../settings/useFollowLanguage';
import { Magnifier } from '../ui/Magnifier';
import { paint } from '../ui/paint';
import type { CaptureMode, PixelImage, PixelsApi } from '../ipc/pixels';
import {
  clampToImage,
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

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

/**
 * The frozen frame covering one screen. Selects a dragged region or a clicked window;
 * Space switches between the two.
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

  useEffect(() => {
    const unsubscribe = api.onCaptureFrozen(async (cursor, next) => {
      setStart(null);
      setMode(next);
      setHovered(null);
      setFrame(null);
      setAim({ at: cursor, nudge: { x: 0, y: 0 } });
      setFrame(await api.frozenFrame());
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void api.cancelCapture();
      if (event.code === 'Space' && !event.repeat) {
        setStart(null);
        setHovered(null);
        setMode((current) => (current === 'region' ? 'window' : 'region'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      void unsubscribe.then((stop) => stop());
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
    void api.revealOverlay();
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

  async function finishWindow(event: PointerEvent) {
    if (event.button !== 0 || !frame) return;
    const found = await api.windowAt(aimAt(event, frame).at);
    if (found) void api.finishSelection(found);
  }

  function finish(event: PointerEvent) {
    if (mode === 'window') return void finishWindow(event);
    if (!start || !frame) return;
    const rect = rectBetween(start, aimAt(event, frame).at);
    setStart(null);
    if (rect.width > 0 && rect.height > 0) void api.finishSelection(rect);
  }

  const picked = mode === 'window' ? hovered : start && aim ? rectBetween(start, aim.at) : null;

  return (
    <div
      className={mode === 'window' ? 'overlay picking-window' : 'overlay'}
      aria-label={t('overlay.selection')}
      onPointerDown={(event) => {
        if (event.button !== 0 || !frame) return;
        const next = aimAt(event, frame);
        setAim(next);
        if (mode === 'region') setStart(next.at);
      }}
      onPointerMove={(event) => {
        if (frame) setAim(aimAt(event, frame));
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
      {mode === 'region' && frame && aim && (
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
    </div>
  );
}
