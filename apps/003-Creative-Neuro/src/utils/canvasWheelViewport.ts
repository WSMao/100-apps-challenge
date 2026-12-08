import { reportWheelConsumer } from './wheelDebug.ts';

export interface CanvasWheelViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface CanvasWheelInput {
  deltaX: number;
  deltaY: number;
  deltaMode?: number;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  pointerX: number;
  pointerY: number;
  minZoom?: number;
  maxZoom?: number;
}

/**
 * Computes the next ReactFlow viewport for intercepted wheel gestures:
 * - Shift + wheel -> horizontal pan
 * - Cmd/Ctrl + wheel (or trackpad pinch) -> pointer-centered zoom
 * - Pure side-wheel (!shiftKey && dx !== 0 && dy === 0) -> pointer-centered zoom
 * Returns null if the event should fall through to ReactFlow's default panOnScroll.
 */
export function computeCanvasWheelViewport(
  viewport: CanvasWheelViewport,
  input: CanvasWheelInput
): CanvasWheelViewport | null {
  const unitScale = input.deltaMode === 1 ? 16 : input.deltaMode === 2 ? 100 : 1;
  const dx = input.deltaX * unitScale;
  const dy = input.deltaY * unitScale;

  if (input.shiftKey) {
    const scrollDelta = dy !== 0 ? dy : dx;
    if (scrollDelta === 0) return null;
    return {
      ...viewport,
      x: viewport.x - scrollDelta * 4,
    };
  }

  const isPinchZoom = input.metaKey || input.ctrlKey;
  const isSideWheelZoom = !isPinchZoom && dx !== 0 && Math.abs(dy) === 0;
  if (isPinchZoom || isSideWheelZoom) {
    const zoomDelta = dy !== 0 ? dy : dx;
    if (zoomDelta === 0) return null;
    const minZoom = input.minZoom ?? 0.1;
    const maxZoom = input.maxZoom ?? 2.5;
    const sensitivity = input.ctrlKey && !input.metaKey ? 0.012 : 0.002;
    const factor = Math.exp(-zoomDelta * sensitivity);
    const nextZoom = Math.min(maxZoom, Math.max(minZoom, viewport.zoom * factor));
    const ratio = nextZoom / viewport.zoom;
    return {
      x: input.pointerX - (input.pointerX - viewport.x) * ratio,
      y: input.pointerY - (input.pointerY - viewport.y) * ratio,
      zoom: nextZoom,
    };
  }

  return null;
}

export interface WheelGestureGuardInput {
  buttons: number;
  isDraggingOrPanning?: boolean;
  deltaX: number;
  deltaY: number;
  deltaMode?: number;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
}

export interface WheelGestureGuardResult {
  allowPinchZoom: boolean;
  allowSideWheelZoom: boolean;
}

const PAN_TO_PINCH_COOLDOWN_MS = 180;
const VERTICAL_TO_SIDE_WHEEL_COOLDOWN_MS = 250;
const PINCH_GESTURE_GAP_MS = 150;
const PINCH_DEADZONE_PX = 4;

/**
 * Stateful per-viewport guard that prevents accidental zoom during:
 * 1. Active mouse-button drag/pan (e.g. 2-finger right-drag or 3-finger left-drag)
 * 2. Trackpad micro-pinch jitter (< 4px accumulated delta) or right after panning
 * 3. Horizontal momentum tails right after vertical/diagonal 2-finger scrolling
 */
export function createWheelGestureGuard() {
  let lastPanWheelAt = -Infinity;
  let lastVerticalWheelAt = -Infinity;
  let lastPinchAt = -Infinity;
  let pinchAccumDelta = 0;
  let pinchActive = false;

  const resetPinch = () => {
    pinchActive = false;
    pinchAccumDelta = 0;
  };

  return {
    evaluate(
      input: WheelGestureGuardInput,
      now: number = typeof performance !== 'undefined' ? performance.now() : Date.now()
    ): WheelGestureGuardResult {
      if (input.buttons !== 0 || input.isDraggingOrPanning) {
        resetPinch();
        return { allowPinchZoom: false, allowSideWheelZoom: false };
      }

      if (input.shiftKey) {
        resetPinch();
        return { allowPinchZoom: false, allowSideWheelZoom: false };
      }

      const unitScale = input.deltaMode === 1 ? 16 : input.deltaMode === 2 ? 100 : 1;
      const dx = input.deltaX * unitScale;
      const dy = input.deltaY * unitScale;

      if (input.metaKey) {
        return { allowPinchZoom: true, allowSideWheelZoom: false };
      }

      if (input.ctrlKey) {
        if (now - lastPanWheelAt < PAN_TO_PINCH_COOLDOWN_MS) {
          resetPinch();
          return { allowPinchZoom: false, allowSideWheelZoom: false };
        }
        if (now - lastPinchAt > PINCH_GESTURE_GAP_MS) {
          resetPinch();
        }
        lastPinchAt = now;
        const delta = dy !== 0 ? dy : dx;
        pinchAccumDelta += delta;
        if (!pinchActive) {
          if (Math.abs(pinchAccumDelta) < PINCH_DEADZONE_PX) {
            return { allowPinchZoom: false, allowSideWheelZoom: false };
          }
          pinchActive = true;
        }
        return { allowPinchZoom: true, allowSideWheelZoom: false };
      }

      if (Math.abs(dy) > 0) {
        lastVerticalWheelAt = now;
        lastPanWheelAt = now;
        resetPinch();
        return { allowPinchZoom: false, allowSideWheelZoom: false };
      }

      if (dx !== 0) {
        if (now - lastVerticalWheelAt < VERTICAL_TO_SIDE_WHEEL_COOLDOWN_MS) {
          lastPanWheelAt = now;
          return { allowPinchZoom: false, allowSideWheelZoom: false };
        }
        return { allowPinchZoom: false, allowSideWheelZoom: true };
      }

      return { allowPinchZoom: false, allowSideWheelZoom: false };
    },
  };
}

/**
 * Shared native `wheel` handler for ReactFlow viewports (Canvas & FocusDiagramModal).
 * Enforces drag/button, pinch deadzone, and cooldown guards while preventing browser page zoom.
 */
export function handleReactFlowWheelEvent(
  e: WheelEvent,
  containerEl: HTMLElement,
  guard: ReturnType<typeof createWheelGestureGuard>,
  getViewport: () => CanvasWheelViewport,
  setViewport: (vp: CanvasWheelViewport) => void,
  bounds: { minZoom: number; maxZoom: number }
): void {
  if (isWheelRegionTarget(e.target)) return;
  const guardResult = guard.evaluate({
    buttons: e.buttons,
    deltaX: e.deltaX,
    deltaY: e.deltaY,
    deltaMode: e.deltaMode,
    shiftKey: e.shiftKey,
    metaKey: e.metaKey,
    ctrlKey: e.ctrlKey,
  });

  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    e.stopPropagation();
    if (!guardResult.allowPinchZoom) return;
  } else if (!e.shiftKey && e.deltaX !== 0 && Math.abs(e.deltaY) === 0) {
    if (!guardResult.allowSideWheelZoom) {
      if (e.buttons !== 0) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
  } else if (e.buttons !== 0) {
    return;
  }

  const rect = containerEl.getBoundingClientRect();
  const nextViewport = computeCanvasWheelViewport(getViewport(), {
    deltaX: e.deltaX,
    deltaY: e.deltaY,
    deltaMode: e.deltaMode,
    shiftKey: e.shiftKey,
    metaKey: e.metaKey,
    ctrlKey: e.ctrlKey,
    pointerX: e.clientX - rect.left,
    pointerY: e.clientY - rect.top,
    minZoom: bounds.minZoom,
    maxZoom: bounds.maxZoom,
  });

  if (!nextViewport) return;
  reportWheelConsumer(e, 'canvas');
  e.preventDefault();
  e.stopPropagation();
  setViewport(nextViewport);
}

/**
 * True when a wheel event targets a region that owns its own wheel handling (e.g. the Mermaid
 * panel, `data-wheel-region`). Canvas wheel listeners must yield to it, whatever gesture owner
 * lock a previous wheel left behind (ADR-0005).
 */
export function isWheelRegionTarget(target: EventTarget | null): boolean {
  const el = target as Element | null;
  return Boolean(el?.closest?.('[data-wheel-region="true"]'));
}

/**
 * Cmd/Ctrl + wheel (and trackpad pinch) is a canvas zoom gesture, never a browser page zoom: the
 * default action is cancelled for every such wheel event, in every guard state (pinch deadzone,
 * cooldown, min/max zoom, outside the canvas), so Chrome can't scale the toolbars and header.
 * Registered in capture phase so inner `stopPropagation` can't skip it.
 */
export function installBrowserZoomGuard(target: Window): () => void {
  const guard = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) e.preventDefault();
  };
  target.addEventListener('wheel', guard, { capture: true, passive: false });
  return () => target.removeEventListener('wheel', guard, { capture: true });
}

export type WheelGestureOwner = 'page' | Element;

const POINTER_UNLOCK_DISTANCE_PX = 12;

/**
 * Tracks which viewport owns the active wheel gesture based on pointer position:
 * while the pointer stays stationary (<= 12px movement), ownership stays locked
 * to where scrolling began (e.g. 'page') even if a MindMap slides under the
 * cursor. Only when the pointer actually moves (> 12px) does it re-evaluate
 * the target underneath.
 */
export function createWheelGestureOwnerTracker() {
  let lastEvent: Event | null = null;
  let hasLocked = false;
  let lockedPointerX = 0;
  let lockedPointerY = 0;
  let lockedOwner: WheelGestureOwner = 'page';

  return {
    resolve(
      event: Event,
      closestMindMapEl: Element | null,
      clientX: number = 0,
      clientY: number = 0
    ): WheelGestureOwner {
      if (event === lastEvent) {
        return lockedOwner;
      }
      const ownerDisconnected =
        lockedOwner !== 'page' &&
        'isConnected' in lockedOwner &&
        !(lockedOwner as Element).isConnected;

      const pointerMoved =
        Math.hypot(clientX - lockedPointerX, clientY - lockedPointerY) >
        POINTER_UNLOCK_DISTANCE_PX;

      if (!hasLocked || ownerDisconnected || pointerMoved) {
        lockedOwner = closestMindMapEl ?? 'page';
        lockedPointerX = clientX;
        lockedPointerY = clientY;
        hasLocked = true;
      }

      lastEvent = event;
      return lockedOwner;
    },
  };
}

export const sharedWheelGestureOwner = createWheelGestureOwnerTracker();
