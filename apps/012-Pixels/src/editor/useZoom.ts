import { keyOf } from '../ui/keys';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

const MIN = 0.25;
/** At most this many screen pixels to one picture pixel, near enough to see each one. */
const MAX_PIXEL = 64;
/** From this many on, pixels are drawn as sharp squares rather than smoothed. */
const SHARP_FROM = 2;

interface Size {
  width: number;
  height: number;
}

/** The size that fills the stage, as screen pixels per picture pixel; 1 if unknown. */
function fillOf(stage: HTMLElement, canvas: Size) {
  const padding = 48;
  const room = [stage.clientWidth - padding, stage.clientHeight - padding];
  return room[0] > 0 && room[1] > 0 ? Math.min(room[0] / canvas.width, room[1] / canvas.height) : 1;
}

/** The size the stylesheet shows the picture at: filling the stage, but never above its own size. */
function fitOf(stage: HTMLElement, canvas: Size) {
  return Math.min(1, fillOf(stage, canvas));
}

/** How much one press of Cmd/Ctrl and + or - zooms. */
const KEY_STEP = 1.25;

/**
 * Zooms the picture on screen with the scroll wheel, toward the pointer; the
 * picture itself keeps its size. 1 is the picture fitted to the stage, never
 * above its own size. `key` changes, such as another tab, go back to that.
 * When the board's `size` changes, the picture keeps its size on screen.
 */
export function useZoom(key: unknown, size: Size | null) {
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

  // Cmd/Ctrl with + or - zooms about the middle; 0 fills the window; 1 is the picture's own size.
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
      const element = stage.current;
      const canvas = element?.querySelector('canvas');
      if (!element || !canvas) return;
      const fit = fitOf(element, canvas);
      const clamp = (value: number) => Math.min(MAX_PIXEL / fit, Math.max(MIN, value));
      let next: ((now: number) => number) | null = null;
      const key = keyOf(event);
      if (key === '=' || key === '+') next = (now) => clamp(now * KEY_STEP);
      else if (key === '-' || key === '_') next = (now) => clamp(now / KEY_STEP);
      else if (key === '0') next = () => fillOf(element, canvas) / fit;
      else if (key === '1') next = () => 1 / fit;
      if (!next) return;
      event.preventDefault();
      const box = element.getBoundingClientRect();
      const middle = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
      const shown = canvas.getBoundingClientRect();
      anchor.current = {
        fx: shown.width ? (middle.clientX - shown.left) / shown.width : 0.5,
        fy: shown.height ? (middle.clientY - shown.top) / shown.height : 0.5,
        ...middle,
      };
      setZoom(next);
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);

  // A board made bigger or smaller keeps the screen pixels per picture pixel it had, so
  // nothing on it seems to shrink or grow. Once shown, each size is noted for the next.
  const shownAt = useRef<{ key: unknown; width: number; height: number; scale: number } | null>(null);
  useLayoutEffect(() => {
    const element = stage.current;
    if (!element || !size) return;
    const before = shownAt.current;
    const resized = before && (before.width !== size.width || before.height !== size.height);
    if (before && before.key === key && resized) {
      const kept = before.scale / fitOf(element, size);
      if (Math.abs(kept - zoom) > 1e-9) {
        setZoom(kept);
        return;
      }
    }
    shownAt.current = { key, ...size, scale: fitOf(element, size) * zoom };
  });

  // Scroll so the point that was under the pointer still is.
  useLayoutEffect(() => {
    const element = stage.current;
    const canvas = element?.querySelector('canvas');
    const at = anchor.current;
    anchor.current = null;
    // Fitted again, nothing is left scrolled out of sight.
    if (element && zoom === 1) {
      element.scrollLeft = 0;
      element.scrollTop = 0;
      return;
    }
    if (!element || !canvas || !at) return;
    const box = canvas.getBoundingClientRect();
    element.scrollLeft += box.left + at.fx * box.width - at.clientX;
    element.scrollTop += box.top + at.fy * box.height - at.clientY;
  }, [zoom]);

  /** The canvas size on screen; none when fitted, leaving it to the stylesheet. */
  function canvasStyle(): CSSProperties | undefined {
    const element = stage.current;
    if (zoom === 1 || !element || !size) return undefined;
    const { width, height } = size;
    const fit = fitOf(element, size);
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
