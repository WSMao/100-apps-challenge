import { useEffect, useState, type PointerEvent } from 'react';
import { clampToImage, toImagePoint, type Point, type Size } from './selection';

/** Where the selection cursor is, in image pixels. */
export interface Aim {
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

/** The selection cursor over `frame`: it follows the pointer, and the arrow keys nudge it. */
export function useAim(frame: Size | null) {
  const [aim, setAim] = useState<Aim | null>(null);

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

  /** Where the pointer of `event` aims. */
  function aimAt(event: PointerEvent, image: Size): Aim {
    const nudge = aim?.nudge ?? { x: 0, y: 0 };
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const pointer = toImagePoint({ x: event.clientX, y: event.clientY }, viewport, image);
    return { at: clampToImage({ x: pointer.x + nudge.x, y: pointer.y + nudge.y }, image), nudge };
  }

  return { aim, setAim, aimAt };
}
