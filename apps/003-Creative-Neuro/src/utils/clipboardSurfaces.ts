/**
 * Creative-Neuro Clipboard Surfaces (#99)
 * Path: src/utils/clipboardSurfaces.ts
 *
 * Every canvas that can receive a paste (the Page, each Diagram, each MindMap) registers itself here
 * so the keyboard / context-menu paste can turn a screen point into that canvas's own world
 * coordinates ("paste at the mouse; viewport centre when the mouse is not over the canvas").
 */

import type { Point } from '../types/index.ts';
import type { NodeClipScope } from './nodeClipboard.ts';

export interface ClipboardSurface {
  element: () => HTMLElement | null;
  /** Screen point -> the canvas's own world / flow coordinates. */
  toWorld: (clientX: number, clientY: number) => Point | null;
}

const surfaces = new Map<string, ClipboardSurface[]>();

export function clipboardSurfaceKey(scope: NodeClipScope): string {
  if (scope.kind === 'page' || scope.kind === 'local') return scope.kind;
  return `${scope.kind}:${scope.path.join('::')}`;
}

/** Registers a surface; the most recently registered surface of a key wins (Focus over the Page mirror). */
export function registerClipboardSurface(key: string, surface: ClipboardSurface): () => void {
  surfaces.set(key, [...(surfaces.get(key) ?? []), surface]);
  return () => {
    const rest = (surfaces.get(key) ?? []).filter((s) => s !== surface);
    if (rest.length > 0) surfaces.set(key, rest);
    else surfaces.delete(key);
  };
}

/**
 * Paste anchor for a scope: the pointer when it is over that canvas, otherwise the canvas's visible
 * centre; `null` when the canvas has no registered surface (callers then use their own fallback).
 */
export function resolveClipboardAnchor(
  key: string,
  pointer: { x: number; y: number } | null
): Point | null {
  const list = surfaces.get(key);
  const surface = list?.[list.length - 1];
  const el = surface?.element();
  if (!surface || !el) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const inside =
    pointer !== null &&
    pointer.x >= rect.left &&
    pointer.x <= rect.right &&
    pointer.y >= rect.top &&
    pointer.y <= rect.bottom;
  const cx = inside ? pointer!.x : rect.left + rect.width / 2;
  const cy = inside ? pointer!.y : rect.top + rect.height / 2;
  return surface.toWorld(cx, cy);
}
