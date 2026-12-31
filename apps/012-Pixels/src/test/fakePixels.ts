import { vi } from 'vitest';
import type { CaptureMode, PixelImage, PixelsApi, Tool } from '../ipc/pixels';
import type { Locale } from '../i18n';
import type { Point, Size } from '../overlay/selection';
import type { Modifier, Platform } from '../settings/settings';

export function image(width: number, height: number): PixelImage {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

/** A fake call layer whose events the test fires by hand. */
export function fakePixels() {
  const frozen: Array<(cursor: Point | null, mode: CaptureMode, hotkey: Modifier[]) => void> = [];
  const screenFrozen: Array<(hotkey: Modifier[], held: Modifier[]) => void> = [];
  /** Images waiting for the editor, as the Rust inbox holds them. */
  const inbox: PixelImage[] = [];
  const listeners = {
    frozen: (
      cursor: Point | null = { x: 0, y: 0 },
      mode: CaptureMode = 'region',
      hotkey: Modifier[] = [],
    ) => frozen.forEach((listener) => listener(cursor, mode, hotkey)),
    screenFrozen: (hotkey: Modifier[], held: Modifier[]) =>
      screenFrozen.forEach((listener) => listener(hotkey, held)),
    tool: (_tool: Tool) => {},
    overlayHidden: () => {},
    /** Puts images in the inbox and announces them. */
    add: (...images: PixelImage[]) => {
      inbox.push(...images);
      listeners.added();
    },
    added: () => {},
    quitRequested: () => {},
    failed: (_message: string) => {},
    permissionRequired: () => {},
    openSettings: () => {},
    captureSaved: () => {},
    colorPicked: (_color: string) => {},
    saveFolderChosen: (_folder: string | null) => {},
    language: (_locale: Locale) => {},
    whiteboard: (_size: Size) => {},
  };
  const api = {
    platform: 'macos' as Platform,
    setLanguage: vi.fn<PixelsApi['setLanguage']>(async () => {}),
    onLanguageChanged: vi.fn<PixelsApi['onLanguageChanged']>(async (listener) => {
      listeners.language = listener;
      return () => {};
    }),
    onOpenSettings: vi.fn<PixelsApi['onOpenSettings']>(async (listener) => {
      listeners.openSettings = listener;
      return () => {};
    }),
    loadSettings: vi.fn<PixelsApi['loadSettings']>(async () => null),
    saveSettings: vi.fn<PixelsApi['saveSettings']>(async () => {}),
    applyShortcuts: vi.fn<PixelsApi['applyShortcuts']>(async () => []),
    systemScreenshotHotkeys: vi.fn<PixelsApi['systemScreenshotHotkeys']>(async () => null),
    openKeyboardSettings: vi.fn<PixelsApi['openKeyboardSettings']>(async () => {}),
    pickFolder: vi.fn<PixelsApi['pickFolder']>(async () => null),
    autostartEnabled: vi.fn<PixelsApi['autostartEnabled']>(async () => false),
    setAutostart: vi.fn<PixelsApi['setAutostart']>(async () => {}),
    onCaptureFrozen: vi.fn<PixelsApi['onCaptureFrozen']>(async (listener) => {
      frozen.push(listener);
      return () => void frozen.splice(frozen.indexOf(listener), 1);
    }),
    onOverlayHidden: vi.fn<PixelsApi['onOverlayHidden']>(async (listener) => {
      listeners.overlayHidden = listener;
      return () => {};
    }),
    onScreenFrozen: vi.fn<PixelsApi['onScreenFrozen']>(async (listener) => {
      screenFrozen.push(listener);
      return () => void screenFrozen.splice(screenFrozen.indexOf(listener), 1);
    }),
    shareImage: vi.fn<PixelsApi['shareImage']>(async () => {}),
    setSaveFolder: vi.fn<PixelsApi['setSaveFolder']>(async () => {}),
    onSaveFolderChosen: vi.fn<PixelsApi['onSaveFolderChosen']>(async (listener) => {
      listeners.saveFolderChosen = listener;
      return () => {};
    }),
    captureSaved: vi.fn<PixelsApi['captureSaved']>(async () => {}),
    onCaptureSaved: vi.fn<PixelsApi['onCaptureSaved']>(async (listener) => {
      listeners.captureSaved = listener;
      return () => {};
    }),
    onToolOpened: vi.fn<PixelsApi['onToolOpened']>(async (listener) => {
      listeners.tool = listener;
      return () => {};
    }),
    frozenFrame: vi.fn<PixelsApi['frozenFrame']>(async () => null),
    windowAt: vi.fn<PixelsApi['windowAt']>(async () => null),
    revealOverlay: vi.fn<PixelsApi['revealOverlay']>(async () => {}),
    finishSelection: vi.fn<PixelsApi['finishSelection']>(async () => {}),
    cancelCapture: vi.fn<PixelsApi['cancelCapture']>(async () => {}),
    onWhiteboardOpened: vi.fn<PixelsApi['onWhiteboardOpened']>(async (listener) => {
      listeners.whiteboard = listener;
      return () => {};
    }),
    revealWhiteboard: vi.fn<PixelsApi['revealWhiteboard']>(async () => {}),
    closeWhiteboard: vi.fn<PixelsApi['closeWhiteboard']>(async () => {}),
    saveWhiteboard: vi.fn<PixelsApi['saveWhiteboard']>(async () => {}),
    pickColor: vi.fn<PixelsApi['pickColor']>(async () => {}),
    startColorPicker: vi.fn<PixelsApi['startColorPicker']>(async () => {}),
    onColorPicked: vi.fn<PixelsApi['onColorPicked']>(async (listener) => {
      listeners.colorPicked = listener;
      return () => {};
    }),
    copyText: vi.fn<PixelsApi['copyText']>(async () => {}),
    onImageAdded: vi.fn<PixelsApi['onImageAdded']>(async (listener) => {
      listeners.added = listener;
      return () => {};
    }),
    onCaptureFailed: vi.fn<PixelsApi['onCaptureFailed']>(async (listener) => {
      listeners.failed = listener;
      return () => {};
    }),
    onScreenPermissionRequired: vi.fn<PixelsApi['onScreenPermissionRequired']>(
      async (listener) => {
        listeners.permissionRequired = listener;
        return () => {};
      },
    ),
    openScreenRecordingSettings: vi.fn<PixelsApi['openScreenRecordingSettings']>(async () => {}),
    takeImage: vi.fn<PixelsApi['takeImage']>(async () => inbox.shift() ?? null),
    onQuitRequested: vi.fn<PixelsApi['onQuitRequested']>(async (listener) => {
      listeners.quitRequested = listener;
      return () => {};
    }),
    setUnsaved: vi.fn<PixelsApi['setUnsaved']>(async () => {}),
    quit: vi.fn<PixelsApi['quit']>(async () => {}),
    copyImage: vi.fn<PixelsApi['copyImage']>(async () => {}),
    savedFileNames: vi.fn<PixelsApi['savedFileNames']>(async () => []),
    saveImage: vi.fn<PixelsApi['saveImage']>(async (_, { name }) => `/pictures/Pixels/${name}`),
    saveImageAs: vi.fn<PixelsApi['saveImageAs']>(async (_, { name }) => `/elsewhere/${name}`),
    overwriteImage: vi.fn<PixelsApi['overwriteImage']>(async (_, path) => path),
  } satisfies PixelsApi;
  return { api, listeners, inbox };
}
