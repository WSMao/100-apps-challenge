import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Magnifier } from '../ui/Magnifier';
import { paint } from '../ui/paint';
import type { PixelImage, PixelsApi } from '../ipc/pixels';
import { clampToImage, rectBetween, toImagePoint, type Point, type Size } from './selection';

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

/** The frozen frame covering one screen, with a rubber-band region selection. */
export function Overlay({ api }: { api: PixelsApi }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState<PixelImage | null>(null);
  const [aim, setAim] = useState<Aim | null>(null);
  /** The corner where the drag began, in image pixels. */
  const [start, setStart] = useState<Point | null>(null);

  useEffect(() => {
    const unsubscribe = api.onCaptureFrozen(async (cursor) => {
      setStart(null);
      setFrame(null);
      setAim({ at: cursor, nudge: { x: 0, y: 0 } });
      setFrame(await api.frozenFrame());
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void api.cancelCapture();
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

  function aimAt(event: PointerEvent, image: Size): Aim {
    const nudge = aim?.nudge ?? { x: 0, y: 0 };
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const pointer = toImagePoint({ x: event.clientX, y: event.clientY }, viewport, image);
    return { at: clampToImage({ x: pointer.x + nudge.x, y: pointer.y + nudge.y }, image), nudge };
  }

  function finish(event: PointerEvent) {
    if (!start || !frame) return;
    const rect = rectBetween(start, aimAt(event, frame).at);
    setStart(null);
    if (rect.width > 0 && rect.height > 0) void api.finishSelection(rect);
  }

  const selection = start && aim ? rectBetween(start, aim.at) : null;

  return (
    <div
      className="overlay"
      aria-label="截圖選取畫面"
      onPointerDown={(event) => {
        if (event.button !== 0 || !frame) return;
        const next = aimAt(event, frame);
        setAim(next);
        setStart(next.at);
      }}
      onPointerMove={(event) => {
        if (frame) setAim(aimAt(event, frame));
      }}
      onPointerUp={finish}
      onContextMenu={(event) => event.preventDefault()}
    >
      <canvas ref={canvas} />
      {frame && selection && (
        <div
          className="selection"
          style={{
            left: percent(selection.x, frame.width),
            top: percent(selection.y, frame.height),
            width: percent(selection.width, frame.width),
            height: percent(selection.height, frame.height),
          }}
        />
      )}
      {frame && aim && (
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
            {selection && (
              <div className="selection-size">
                {selection.width} × {selection.height}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
