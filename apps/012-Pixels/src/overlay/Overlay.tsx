import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { paint } from '../ui/paint';
import type { CaptureMode, PixelImage, PixelsApi } from '../ipc/pixels';
import {
  toImagePoint,
  toImageRect,
  toViewportRect,
  type PixelRect,
  type Point,
} from './selection';

interface Drag {
  from: Point;
  to: Point;
}

const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });

/**
 * The frozen frame covering one screen. Selects a dragged region or a clicked window;
 * Space switches between the two.
 */
export function Overlay({ api }: { api: PixelsApi }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState<PixelImage | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [mode, setMode] = useState<CaptureMode>('region');
  const [pointer, setPointer] = useState<Point | null>(null);
  const [hovered, setHovered] = useState<PixelRect | null>(null);

  useEffect(() => {
    const unsubscribe = api.onCaptureFrozen(async (next) => {
      setDrag(null);
      setMode(next);
      setPointer(null);
      setHovered(null);
      setFrame(await api.frozenFrame());
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void api.cancelCapture();
      if (event.code === 'Space' && !event.repeat) {
        setDrag(null);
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
    if (!frame || !canvas.current) return;
    paint(canvas.current, frame);
    void api.revealOverlay();
  }, [api, frame]);

  useEffect(() => {
    if (mode !== 'window' || !pointer || !frame) return;
    let stale = false;
    void api.windowAt(toImagePoint(pointer, viewport(), frame)).then((found) => {
      if (!stale) setHovered(found);
    });
    return () => {
      stale = true;
    };
  }, [api, mode, pointer, frame]);

  const at = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });

  async function finishWindow(event: PointerEvent) {
    if (event.button !== 0 || !frame) return;
    const found = await api.windowAt(toImagePoint(at(event), viewport(), frame));
    if (found) void api.finishSelection(found);
  }

  function finish(event: PointerEvent) {
    if (mode === 'window') return void finishWindow(event);
    if (!drag || !frame) return;
    const rect = toImageRect(drag.from, at(event), viewport(), frame);
    setDrag(null);
    if (rect.width > 0 && rect.height > 0) void api.finishSelection(rect);
  }

  const highlight =
    mode === 'window' && hovered && frame ? toViewportRect(hovered, viewport(), frame) : null;

  return (
    <div
      className={mode === 'window' ? 'overlay picking-window' : 'overlay'}
      aria-label="截圖選取畫面"
      onPointerDown={(event) => {
        if (mode !== 'region' || event.button !== 0) return;
        setDrag({ from: at(event), to: at(event) });
      }}
      onPointerMove={(event) => {
        setPointer(at(event));
        if (drag) setDrag({ from: drag.from, to: at(event) });
      }}
      onPointerUp={finish}
      onContextMenu={(event) => event.preventDefault()}
    >
      <canvas ref={canvas} />
      {highlight && (
        <div
          className="selection"
          data-testid="window-highlight"
          style={{
            left: highlight.x,
            top: highlight.y,
            width: highlight.width,
            height: highlight.height,
          }}
        />
      )}
      {drag && (
        <div
          className="selection"
          style={{
            left: Math.min(drag.from.x, drag.to.x),
            top: Math.min(drag.from.y, drag.to.y),
            width: Math.abs(drag.to.x - drag.from.x),
            height: Math.abs(drag.to.y - drag.from.y),
          }}
        />
      )}
    </div>
  );
}
