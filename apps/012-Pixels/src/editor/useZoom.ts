import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

const MIN = 0.25;
const MAX = 8;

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
      setZoom((now) => Math.min(MAX, Math.max(MIN, now * Math.exp(-event.deltaY * 0.002))));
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
    const padding = 48;
    const room = [element.clientWidth - padding, element.clientHeight - padding];
    const fit = room[0] > 0 && room[1] > 0 ? Math.min(1, room[0] / width, room[1] / height) : 1;
    return {
      width: width * fit * zoom,
      height: height * fit * zoom,
      maxWidth: 'none',
      maxHeight: 'none',
      flexShrink: 0,
    };
  }

  return { stage, zoom, canvasStyle };
}
