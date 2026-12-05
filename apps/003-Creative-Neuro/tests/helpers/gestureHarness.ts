/**
 * Gesture harness for the node-only vitest environment (no DOM library is installed).
 *
 * The real component is rendered with `renderToStaticMarkup`; a wrapper around the JSX runtime
 * records the props (event handlers, refs) of every element, keyed by `data-testid` /
 * `data-diagram-*` attributes. A test then invokes the SAME handler closure the component wired
 * onto that element, with a synthetic mouse event, and dispatches `mousemove` / `mouseup` to the
 * window listeners that handler registers. Handlers read layout through refs, so recorded `ref`
 * objects are given a fake element with a deterministic bounding box.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

type Props = Record<string, any>;

export interface RecordedElement {
  type: unknown;
  props: Props;
}

export const recorded = new Map<string, RecordedElement>();

const KEY_ATTRS = ['data-testid', 'data-diagram-viewport', 'data-diagram-world'];

/** Called by the mocked JSX runtime for every created element. */
export function recordElement(type: unknown, props: Props | null): void {
  if (!props) return;
  for (const attr of KEY_ATTRS) {
    const v = props[attr];
    if (v === undefined) continue;
    const key = attr === 'data-testid' ? String(v) : attr === 'data-diagram-viewport' ? 'diagram-viewport' : 'diagram-world';
    recorded.set(key, { type, props });
    if (key === 'diagram-world' || key === 'diagram-viewport') {
      const ref = props.ref;
      if (ref && typeof ref === 'object' && ref.current == null) {
        ref.current = fakeElement();
      }
    }
  }
  // Component props such as MindMapEdgeSvgLayer's onDoubleClickEdge
  if (typeof type === 'function' && typeof props.onDoubleClickEdge === 'function') {
    recorded.set('edge-layer', { type, props });
  }
}

export function fakeElement(width = 2000, height = 1400) {
  return {
    offsetWidth: width,
    offsetHeight: height,
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
      x: 0,
      y: 0,
      toJSON() {},
    }),
    focus() {},
    select() {},
    scrollIntoView() {},
    contains: () => false,
  };
}

type Listener = (ev: any) => void;

/** Minimal `window` so gesture handlers can register / dispatch mousemove + mouseup. */
export function installFakeWindow() {
  const listeners = new Map<string, Set<Listener>>();
  const fake = {
    addEventListener(type: string, fn: Listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: Listener) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent() {
      return true;
    },
    dispatch(type: string, ev: Record<string, unknown>) {
      for (const fn of Array.from(listeners.get(type) ?? [])) fn(ev);
    },
  };
  (globalThis as any).window = fake;
  return {
    fake,
    uninstall() {
      delete (globalThis as any).window;
    },
  };
}

export function mouseEvent(x: number, y: number, extra: Record<string, unknown> = {}) {
  return {
    button: 0,
    clientX: x,
    clientY: y,
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    detail: 1,
    stopPropagation() {},
    preventDefault() {},
    ...extra,
  };
}

export function render(element: React.ReactElement): string {
  recorded.clear();
  return renderToStaticMarkup(element);
}

/** Wraps the dev JSX runtime so every created element is recorded (use inside `vi.mock`). */
export function wrapJsxDevRuntime<T extends { jsxDEV: unknown }>(orig: T): T {
  return {
    ...orig,
    jsxDEV: (type: unknown, props: Props, ...rest: unknown[]) => {
      recordElement(type, props);
      return (orig.jsxDEV as (...a: unknown[]) => unknown)(type, props, ...rest);
    },
  };
}

/** Wraps the production JSX runtime (use inside `vi.mock`). */
export function wrapJsxRuntime<T extends { jsx: unknown; jsxs: unknown }>(orig: T): T {
  return {
    ...orig,
    jsx: (type: unknown, props: Props, ...rest: unknown[]) => {
      recordElement(type, props);
      return (orig.jsx as (...a: unknown[]) => unknown)(type, props, ...rest);
    },
    jsxs: (type: unknown, props: Props, ...rest: unknown[]) => {
      recordElement(type, props);
      return (orig.jsxs as (...a: unknown[]) => unknown)(type, props, ...rest);
    },
  };
}
