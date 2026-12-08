/**
 * Dev-only wheel event inspector (ADR-0005). Enabled by the URL param `?wheelDebug=1`; completely
 * inert otherwise (no listener, no DOM, `reportWheelConsumer` is a single boolean check).
 *
 * It shows the LAST wheel event the browser delivered (deltas, mode, modifiers, target) and which
 * handler claimed it, so a user whose device cannot be reproduced under CDP can send real data.
 */

export type WheelConsumer = 'editor' | 'canvas';

export interface WheelSnapshot {
  deltaX: number;
  deltaY: number;
  deltaZ: number;
  deltaMode: number;
  shift: boolean;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  target: string;
  consumer: WheelConsumer | 'none';
  defaultPrevented: boolean;
}

interface WheelLike {
  deltaX: number;
  deltaY: number;
  deltaZ: number;
  deltaMode: number;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
  target: { getAttribute(name: string): string | null; tagName: string } | null;
}

export function isWheelDebugEnabled(search: string): boolean {
  return /^\??(?:.*&)?wheelDebug=1(?:&.*)?$/.test(search);
}

export function snapshotWheelEvent(e: WheelLike, consumer: WheelConsumer | null): WheelSnapshot {
  const t = e.target;
  const target = t ? t.getAttribute('data-testid') || t.tagName.toLowerCase() : '(none)';
  return {
    deltaX: e.deltaX,
    deltaY: e.deltaY,
    deltaZ: e.deltaZ,
    deltaMode: e.deltaMode,
    shift: e.shiftKey,
    ctrl: e.ctrlKey,
    meta: e.metaKey,
    alt: e.altKey,
    target,
    consumer: consumer ?? 'none',
    defaultPrevented: e.defaultPrevented,
  };
}

export function formatWheelSnapshot(s: WheelSnapshot): string {
  return [
    `deltaX: ${s.deltaX}`,
    `deltaY: ${s.deltaY}`,
    `deltaZ: ${s.deltaZ}`,
    `deltaMode: ${s.deltaMode}`,
    `shift: ${s.shift}  ctrl: ${s.ctrl}  meta: ${s.meta}  alt: ${s.alt}`,
    `target: ${s.target}`,
    `handled by: ${s.consumer}`,
    `defaultPrevented: ${s.defaultPrevented}`,
  ].join('\n');
}

// ---------------------------------------------------------------------------------------------
// Runtime (only active after installWheelDebug)
// ---------------------------------------------------------------------------------------------
let active = false;
const consumers = new WeakMap<Event, WheelConsumer>();

/** Handlers call this when they claim a wheel event. No-op unless the inspector is installed. */
export function reportWheelConsumer(e: Event, consumer: WheelConsumer): void {
  if (!active) return;
  if (!consumers.has(e)) consumers.set(e, consumer);
}

export function installWheelDebug(win: Window = window): () => void {
  const doc = win.document;
  const box = doc.createElement('pre');
  box.setAttribute('data-testid', 'wheel-debug');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText =
    'position:fixed;left:8px;bottom:8px;z-index:2147483647;margin:0;padding:6px 8px;' +
    'font:11px/1.35 ui-monospace,Menlo,monospace;color:#e2e8f0;background:rgba(15,23,42,.92);' +
    'border:1px solid #06b6d4;border-radius:6px;pointer-events:none;white-space:pre;max-width:320px;';
  box.textContent = 'wheelDebug=1: scroll the wheel here...';
  doc.body.appendChild(box);
  active = true;

  const onWheel = (e: WheelEvent) => {
    // Render after the event finished dispatching so defaultPrevented / consumer are final.
    win.setTimeout(() => {
      const snap = snapshotWheelEvent(e as unknown as WheelLike, consumers.get(e) ?? null);
      box.textContent = 'wheelDebug=1 (last wheel event)\n' + formatWheelSnapshot(snap);
      box.setAttribute('data-consumer', snap.consumer);
      const w = win as unknown as { __wheelDebugLog?: WheelSnapshot[] };
      const log = (w.__wheelDebugLog ??= []);
      log.push(snap);
      if (log.length > 50) log.shift();
    }, 0);
  };
  win.addEventListener('wheel', onWheel, { capture: true, passive: true });

  return () => {
    active = false;
    win.removeEventListener('wheel', onWheel, { capture: true });
    box.remove();
  };
}
