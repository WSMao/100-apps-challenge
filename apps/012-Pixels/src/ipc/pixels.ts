/**
 * The only module that talks to Rust. Components receive a `PixelsApi`, so component
 * tests swap in a fake. Mirrors `src-tauri/src/commands.rs` and the events in `shell/`.
 */
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import type { PixelRect, Point, Size } from '../overlay/selection';

/** Raw RGBA pixels, four bytes per pixel. */
export interface PixelImage extends Size {
  data: Uint8ClampedArray<ArrayBuffer>;
}

/** What the overlay selects; mirrors `Mode` in `shell/capture.rs`. */
export type CaptureMode = 'region' | 'window';

export type Unsubscribe = () => void;

/** A design tool that runs on the overlay; the names mirror the Rust `Tool` enum. */
export type Tool = 'ruler' | 'protractor' | 'crosshair';

export interface PixelsApi {
  /**
   * Overlay: a screen has just been frozen, with the cursor at this image pixel, to
   * select in this mode.
   */
  onCaptureFrozen(listener: (cursor: Point, mode: CaptureMode) => void): Promise<Unsubscribe>;
  /** Overlay: a screen has been frozen for a design tool. */
  onToolOpened(listener: (tool: Tool) => void): Promise<Unsubscribe>;
  frozenFrame(): Promise<PixelImage | null>;
  /** Overlay: the frontmost window under an image pixel of the frozen frame. */
  windowAt(point: Point): Promise<PixelRect | null>;
  /** Overlay: the frozen frame is painted, show the window. */
  revealOverlay(): Promise<void>;
  /** Overlay: crop the frozen frame and open the editor. */
  finishSelection(rect: PixelRect): Promise<void>;
  cancelCapture(): Promise<void>;
  /** Editor: a new captured image is available. */
  onCaptureCompleted(listener: () => void): Promise<Unsubscribe>;
  onCaptureFailed(listener: (message: string) => void): Promise<Unsubscribe>;
  capturedImage(): Promise<PixelImage | null>;
  /** Editor: a capture was refused for lack of the macOS screen recording permission. */
  onScreenPermissionRequired(listener: () => void): Promise<Unsubscribe>;
  openScreenRecordingSettings(): Promise<void>;
}

async function image(command: string): Promise<PixelImage | null> {
  const body = await invoke<ArrayBuffer>(command);
  if (body.byteLength === 0) return null;
  const header = new DataView(body);
  return {
    width: header.getUint32(0, true),
    height: header.getUint32(4, true),
    data: new Uint8ClampedArray(body, 8),
  };
}

function on<T>(event: string, listener: (payload: T) => void): Promise<Unsubscribe> {
  return getCurrentWebviewWindow().listen<T>(event, ({ payload }) => listener(payload));
}

export const tauriPixels: PixelsApi = {
  onCaptureFrozen: (listener) =>
    on<{ cursor: Point; mode: CaptureMode }>('capture-frozen', ({ cursor, mode }) =>
      listener(cursor, mode),
    ),
  onToolOpened: (listener) => on('tool-opened', listener),
  frozenFrame: () => image('frozen_frame'),
  windowAt: ({ x, y }) => invoke('window_at', { x, y }),
  revealOverlay: () => invoke('reveal_overlay'),
  finishSelection: (rect) => invoke('finish_selection', { rect }),
  cancelCapture: () => invoke('cancel_capture'),
  onCaptureCompleted: (listener) => on('capture-completed', listener),
  onCaptureFailed: (listener) => on('capture-failed', listener),
  capturedImage: () => image('captured_image'),
  onScreenPermissionRequired: (listener) => on('screen-permission-required', listener),
  openScreenRecordingSettings: () => invoke('open_screen_recording_settings'),
};
