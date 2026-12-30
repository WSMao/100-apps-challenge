/**
 * The only module that talks to Rust. Components receive a `PixelsApi`, so component
 * tests swap in a fake. Mirrors `src-tauri/src/commands.rs` and the events in `shell/`.
 */
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import type { Locale } from '../i18n';
import type { CaptureDestination } from '../overlay/destination';
import type { PixelRect, Point, Size } from '../overlay/selection';
import type {
  Action,
  ImageFormat,
  Modifier,
  Platform,
  Shortcuts,
} from '../settings/settings';

/** Raw RGBA pixels, four bytes per pixel. */
export interface PixelImage extends Size {
  data: Uint8ClampedArray<ArrayBuffer>;
}

/** Where a saved file goes. `folder: null` is the default, inside the system pictures folder. */
export interface SaveTarget {
  folder: string | null;
  name: string;
  format: ImageFormat;
}

/** Where on the page the system share sheet points, in CSS pixels. */
export interface Anchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the overlay selects; mirrors `Mode` in `shell/capture.rs`. */
export type CaptureMode = 'region' | 'window';

export type Unsubscribe = () => void;

/** A design tool that runs on the overlay; the names mirror the Rust `Tool` enum. */
export type Tool = 'ruler' | 'protractor' | 'crosshair' | 'picker';

/** A global shortcut the system refused. */
export interface ShortcutFailure {
  action: Action;
  error: string;
}

/** Mirrors `WhiteboardCapture` in `commands.rs`. */
export interface WhiteboardCapture {
  /** `[left, top, right, bottom]` in the layer's pixels; the whole screen if absent. */
  part?: [number, number, number, number];
  keepOpen?: boolean;
}

export interface PixelsApi {
  readonly platform: Platform;
  /** Puts the tray menu in this language and tells every window. */
  setLanguage(locale: Locale): Promise<void>;
  onLanguageChanged(listener: (locale: Locale) => void): Promise<Unsubscribe>;
  /** Editor: the settings dialog was asked for from the tray. */
  onOpenSettings(listener: () => void): Promise<Unsubscribe>;
  /** The settings file as it is, or `null` if there is none yet. */
  loadSettings(): Promise<string | null>;
  saveSettings(json: string): Promise<void>;
  /**
   * Replaces every global shortcut; returns those that failed. The full screen one is also
   * registered with the `destinations` modifiers added, to tell when they are held.
   */
  applyShortcuts(
    bindings: Partial<Shortcuts>,
    destinations: Modifier[],
  ): Promise<ShortcutFailure[]>;
  /** The macOS system shortcut table as JSON; `null` elsewhere or if unreadable. */
  systemScreenshotHotkeys(): Promise<string | null>;
  openKeyboardSettings(): Promise<void>;
  /** `null` when the dialog is cancelled. */
  pickFolder(): Promise<string | null>;
  autostartEnabled(): Promise<boolean>;
  setAutostart(enabled: boolean): Promise<void>;
  /**
   * Overlay: a screen has just been frozen, with the cursor at this image pixel, to
   * select in this mode. `cursor` is `null` on the screens the cursor is not on.
   */
  onCaptureFrozen(
    listener: (cursor: Point | null, mode: CaptureMode, hotkey: Modifier[]) => void,
  ): Promise<Unsubscribe>;
  /** Overlay: the capture has ended without it, e.g. on another screen. */
  onOverlayHidden(listener: () => void): Promise<Unsubscribe>;
  /**
   * Overlay: a screen has been frozen for a full screen capture with `held` down, which
   * is more than the `hotkey` of its shortcut.
   */
  onScreenFrozen(listener: (hotkey: Modifier[], held: Modifier[]) => void): Promise<Unsubscribe>;
  /** Overlay: a screen has been frozen for a design tool. */
  onToolOpened(listener: (tool: Tool) => void): Promise<Unsubscribe>;
  frozenFrame(): Promise<PixelImage | null>;
  /** Overlay: the frontmost window under an image pixel of the frozen frame. */
  windowAt(point: Point): Promise<PixelRect | null>;
  /** Overlay: the frozen frame is painted, show the window. */
  revealOverlay(): Promise<void>;
  /**
   * Overlay: crop the frozen frame (`null`: keep all of it) and send it where
   * `destination` says.
   */
  finishSelection(rect: PixelRect | null, destination: CaptureDestination): Promise<void>;
  /** Hands the image to the system share sheet, as a PNG or JPG file named by `target`. */
  shareImage(image: PixelImage, target: SaveTarget, anchor: Anchor): Promise<void>;
  /** Overlay: asks the editor, which owns the settings, to remember this save folder. */
  setSaveFolder(folder: string | null): Promise<void>;
  /** Editor: the overlay chose a save folder. */
  onSaveFolderChosen(listener: (folder: string | null) => void): Promise<Unsubscribe>;
  cancelCapture(): Promise<void>;
  /** Overlay: the capture the toolbar is for is now in a file. */
  captureSaved(): Promise<void>;
  /** Editor: the newest capture was saved from its toolbar. */
  onCaptureSaved(listener: () => void): Promise<Unsubscribe>;
  /** Editor: new images are waiting in the inbox. */
  onImageAdded(listener: () => void): Promise<Unsubscribe>;
  /** Whiteboard: a new session, to be drawn at this size in image pixels. */
  onWhiteboardOpened(listener: (size: Size) => void): Promise<Unsubscribe>;
  /** Whiteboard: the last drawings are cleared, show the window. */
  revealWhiteboard(): Promise<void>;
  closeWhiteboard(): Promise<void>;
  /**
   * Whiteboard: closes it and opens the screen with `layer`, the drawings on
   * transparency, over it in the editor. It stays open if this fails.
   */
  /**
   * The screen with the whiteboard's drawings, or `part` of it in the layer's pixels,
   * into the editor. With `keepOpen` the whiteboard stays up to be drawn on.
   */
  saveWhiteboard(layer: PixelImage, capture?: WhiteboardCapture): Promise<void>;
  /** Overlay: close the color picker and hand the color (`#RRGGBB`) to the editor. */
  pickColor(color: string): Promise<void>;
  /** Editor: opens the color picker. */
  startColorPicker(): Promise<void>;
  /** Editor: the color picker picked this color. */
  onColorPicked(listener: (color: string) => void): Promise<Unsubscribe>;
  copyText(text: string): Promise<void>;
  onCaptureFailed(listener: (message: string) => void): Promise<Unsubscribe>;
  /** Editor: removes the oldest image from the inbox; `null` when it is empty. */
  takeImage(): Promise<PixelImage | null>;
  /** Editor: the app is asked to quit while something is unsaved. */
  onQuitRequested(listener: () => void): Promise<Unsubscribe>;
  /** Editor: whether any open document is not in a file. */
  setUnsaved(unsaved: boolean): Promise<void>;
  quit(): Promise<void>;
  /** Editor: a capture was refused for lack of the macOS screen recording permission. */
  onScreenPermissionRequired(listener: () => void): Promise<Unsubscribe>;
  openScreenRecordingSettings(): Promise<void>;
  copyImage(image: PixelImage): Promise<void>;
  /** The names already in the save folder. */
  savedFileNames(folder: string | null): Promise<string[]>;
  /** Writes a new file and returns its path; fails rather than replace one. */
  saveImage(image: PixelImage, target: SaveTarget): Promise<string>;
  /** Asks for the place with the system dialog, suggesting `target`. `null` if cancelled. */
  saveImageAs(image: PixelImage, target: SaveTarget): Promise<string | null>;
  /** Writes over `path`, which must be a file this run saved; returns the path. */
  overwriteImage(image: PixelImage, path: string): Promise<string>;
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

/** The length of the JSON (u32 LE), the JSON, then the image as `image` reads it. */
function imageBody(
  { width, height, data }: PixelImage,
  meta: (SaveTarget & { anchor?: Anchor }) | { path: string } | WhiteboardCapture | null,
): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(meta));
  const body = new Uint8Array(12 + json.length + data.length);
  const header = new DataView(body.buffer);
  header.setUint32(0, json.length, true);
  body.set(json, 4);
  header.setUint32(4 + json.length, width, true);
  header.setUint32(8 + json.length, height, true);
  body.set(data, 12 + json.length);
  return body;
}

function on<T>(event: string, listener: (payload: T) => void): Promise<Unsubscribe> {
  return getCurrentWebviewWindow().listen<T>(event, ({ payload }) => listener(payload));
}

export const tauriPixels: PixelsApi = {
  platform: navigator.userAgent.includes('Mac') ? 'macos' : 'windows',
  setLanguage: (language) => invoke('set_language', { language }),
  onLanguageChanged: (listener) => on('language-changed', listener),
  onOpenSettings: (listener) => on('open-settings', listener),
  loadSettings: () => invoke('load_settings'),
  saveSettings: (json) => invoke('save_settings', { json }),
  applyShortcuts: (bindings, destinations) =>
    invoke('apply_shortcuts', { bindings, destinations }),
  systemScreenshotHotkeys: () => invoke('system_screenshot_hotkeys'),
  openKeyboardSettings: () => invoke('open_keyboard_settings'),
  pickFolder: () => invoke('pick_folder'),
  autostartEnabled: () => invoke('autostart_enabled'),
  setAutostart: (enabled) => invoke('set_autostart', { enabled }),
  onCaptureFrozen: (listener) =>
    on<{ cursor: Point | null; mode: CaptureMode; hotkey: Modifier[] }>(
      'capture-frozen',
      ({ cursor, mode, hotkey }) => listener(cursor, mode, hotkey),
    ),
  onOverlayHidden: (listener) => on('overlay-hidden', listener),
  onScreenFrozen: (listener) =>
    on<{ hotkey: Modifier[]; held: Modifier[] }>('screen-frozen', ({ hotkey, held }) =>
      listener(hotkey, held),
    ),
  onToolOpened: (listener) => on('tool-opened', listener),
  frozenFrame: () => image('frozen_frame'),
  windowAt: ({ x, y }) => invoke('window_at', { x, y }),
  revealOverlay: () => invoke('reveal_overlay'),
  finishSelection: (rect, destination) => invoke('finish_selection', { rect, destination }),
  shareImage: (image, target, anchor) =>
    invoke('share_image', imageBody(image, { ...target, anchor })),
  setSaveFolder: (folder) => invoke('set_save_folder', { folder }),
  onSaveFolderChosen: (listener) => on('save-folder-chosen', listener),
  cancelCapture: () => invoke('cancel_capture'),
  captureSaved: () => invoke('capture_saved'),
  onCaptureSaved: (listener) => on('capture-saved', listener),
  onImageAdded: (listener) => on('image-added', listener),
  onWhiteboardOpened: (listener) => on('whiteboard-opened', listener),
  revealWhiteboard: () => invoke('reveal_whiteboard'),
  closeWhiteboard: () => invoke('close_whiteboard'),
  saveWhiteboard: (layer, capture) => invoke('save_whiteboard', imageBody(layer, capture ?? null)),
  pickColor: (color) => invoke('pick_color', { color }),
  startColorPicker: () => invoke('start_color_picker'),
  onColorPicked: (listener) => on('color-picked', listener),
  copyText: (text) => invoke('copy_text', { text }),
  onCaptureFailed: (listener) => on('capture-failed', listener),
  takeImage: () => image('take_image'),
  onQuitRequested: (listener) => on('quit-requested', listener),
  setUnsaved: (unsaved) => invoke('set_unsaved', { unsaved }),
  quit: () => invoke('quit'),
  onScreenPermissionRequired: (listener) => on('screen-permission-required', listener),
  openScreenRecordingSettings: () => invoke('open_screen_recording_settings'),
  copyImage: (image) => invoke('copy_image', imageBody(image, null)),
  savedFileNames: (folder) => invoke('saved_file_names', { folder }),
  saveImage: (image, target) => invoke('save_image', imageBody(image, target)),
  saveImageAs: (image, target) => invoke('save_image_as', imageBody(image, target)),
  overwriteImage: (image, path) => invoke('overwrite_image', imageBody(image, { path })),
};
