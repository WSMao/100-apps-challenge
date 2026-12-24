import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

const MIN = 0.25;
/** At most this many screen pixels to one picture pixel, near enough to see each one. */
const MAX_PIXEL = 64;
/** From this many on, pixels are drawn as sharp squares rather than smoothed. */
const SHARP_FROM = 2;

/** The size that fits the picture in the stage, as screen pixels per picture pixel. */
function fitOf(stage: HTMLElement, canvas: HTMLCanvasElement) {
  const padding = 48;
  const room = [stage.clientWidth - padding, stage.clientHeight - padding];
  return room[0] > 0 && room[1] > 0
    ? Math.min(1, room[0] / canvas.width, room[1] / canvas.height)
    : 1;
}

/**
 * Zooms the picture on screen with the scroll wheel, toward the pointer; the
 * picture itself keeps its size. 1 is the picture fitted to the stage. `key`
 * changes, such as another tab, go back to fitted. Cmd/Ctrl+0 does too.
 */
export function useZoom(key: unknown) {
  const stage = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  // The picture point under the pointer, as fractions of the canvas, to keep there.
  const anchor = useRef<{ fx: number; fy: number; clientX: number; clientY: number } | null>(null);

  useEffect(() => setZoom(1), [key]);

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      const canvas = element.querySelector('canvas');
      if (!canvas) return;
      event.preventDefault();
      const box = canvas.getBoundingClientRect();
      anchor.current = {
        fx: box.width ? (event.clientX - box.left) / box.width : 0.5,
        fy: box.height ? (event.clientY - box.top) / box.height : 0.5,
        clientX: event.clientX,
        clientY: event.clientY,
      };
      const max = MAX_PIXEL / fitOf(element, canvas);
      setZoom((now) => Math.min(max, Math.max(MIN, now * Math.exp(-event.deltaY * 0.002))));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  useEffect(() => {
    const reset = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === '0') {
        event.preventDefault();
        setZoom(1);
      }
    };
    window.addEventListener('keydown', reset);
    return () => window.removeEventListener('keydown', reset);
  }, []);

  // Scroll so the point that was under the pointer still is.
  useLayoutEffect(() => {
    const element = stage.current;
    const canvas = element?.querySelector('canvas');
    const at = anchor.current;
    anchor.current = null;
    if (!element || !canvas || !at) return;
    const box = canvas.getBoundingClientRect();
    element.scrollLeft += box.left + at.fx * box.width - at.clientX;
    element.scrollTop += box.top + at.fy * box.height - at.clientY;
  }, [zoom]);

  /** The canvas size on screen; none when fitted, leaving it to the stylesheet. */
  function canvasStyle(): CSSProperties | undefined {
    const element = stage.current;
    const canvas = element?.querySelector('canvas');
    if (zoom === 1 || !element || !canvas) return undefined;
    const { width, height } = canvas;
    const fit = fitOf(element, canvas);
    return {
      imageRendering: fit * zoom >= SHARP_FROM ? 'pixelated' : undefined,
      width: width * fit * zoom,
      height: height * fit * zoom,
      maxWidth: 'none',
      maxHeight: 'none',
      flexShrink: 0,
    };
  }

  return { stage, zoom, canvasStyle };
}
