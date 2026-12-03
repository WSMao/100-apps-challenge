import { useState, useCallback, useRef } from 'react';
import type React from 'react';
import type { Point } from '../../../types/index.ts';

export interface UseDraggableFloatingBarOptions {
  /** Current default flow/canvas anchor (used when not manually locked). */
  anchor: Point;
  /** Current React Flow zoom level so pointer delta converts 1:1 to flow coordinates. */
  zoom?: number;
}

/**
 * Provides drag-handle state for Floating Action Bars:
 * - Before manual drag: follows `anchor` (node movement / canvas pan), ignoring unrelated label shifts.
 * - After manual drag via the handle: locks at the dragged canvas coordinate until unmounted.
 */
export function useDraggableFloatingBar({
  anchor,
  zoom = 1,
}: UseDraggableFloatingBarOptions) {
  const [lockedPos, setLockedPos] = useState<Point | null>(null);
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  const lockedPosRef = useRef(lockedPos);
  lockedPosRef.current = lockedPos;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const onDragHandleMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const basePos = lockedPosRef.current ?? anchorRef.current;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const z = zoomRef.current || 1;
      const dx = (moveEvent.clientX - startClientX) / z;
      const dy = (moveEvent.clientY - startClientY) / z;
      setLockedPos({
        x: basePos.x + dx,
        y: basePos.y + dy,
      });
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  }, []);

  const currentPos = lockedPos ?? anchor;

  return {
    isLocked: lockedPos !== null,
    currentPos,
    offsetFromAnchor: {
      x: currentPos.x - anchor.x,
      y: currentPos.y - anchor.y,
    },
    onDragHandleMouseDown,
  };
}
