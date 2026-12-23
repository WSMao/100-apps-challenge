import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { paint } from '../ui/paint';
import type { PixelImage, PixelsApi } from '../ipc/pixels';
import { toImageRect, type Point } from './selection';

interface Drag {
  from: Point;
  to: Point;
}

/** The frozen frame covering one screen, with a rubber-band region selection. */
export function Overlay({ api }: { api: PixelsApi }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState<PixelImage | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

  useEffect(() => {
    const unsubscribe = api.onCaptureFrozen(async () => {
      setDrag(null);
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
    if (!frame || !canvas.current) return;
    paint(canvas.current, frame);
    void api.revealOverlay();
  }, [api, frame]);

  const at = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });

  function finish(event: PointerEvent) {
    if (!drag || !frame) return;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const rect = toImageRect(drag.from, at(event), viewport, frame);
    setDrag(null);
    if (rect.width > 0 && rect.height > 0) void api.finishSelection(rect);
  }

  return (
    <div
      className="overlay"
      aria-label="截圖選取畫面"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        setDrag({ from: at(event), to: at(event) });
      }}
      onPointerMove={(event) => {
        if (drag) setDrag({ from: drag.from, to: at(event) });
      }}
      onPointerUp={finish}
      onContextMenu={(event) => event.preventDefault()}
    >
      <canvas ref={canvas} />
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
