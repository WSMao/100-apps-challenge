import { vi } from 'vitest';
import type { PixelImage, PixelsApi } from '../ipc/pixels';
import type { Point } from '../overlay/selection';

export function image(width: number, height: number): PixelImage {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

/** A fake call layer whose events the test fires by hand. */
export function fakePixels() {
  const listeners = {
    frozen: (_cursor: Point) => {},
    completed: () => {},
    failed: (_message: string) => {},
    permissionRequired: () => {},
  };
  const api = {
    onCaptureFrozen: vi.fn<PixelsApi['onCaptureFrozen']>(async (listener) => {
      listeners.frozen = listener;
      return () => {};
    }),
    frozenFrame: vi.fn<PixelsApi['frozenFrame']>(async () => null),
    revealOverlay: vi.fn<PixelsApi['revealOverlay']>(async () => {}),
    finishSelection: vi.fn<PixelsApi['finishSelection']>(async () => {}),
    cancelCapture: vi.fn<PixelsApi['cancelCapture']>(async () => {}),
    onCaptureCompleted: vi.fn<PixelsApi['onCaptureCompleted']>(async (listener) => {
      listeners.completed = listener;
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
    capturedImage: vi.fn<PixelsApi['capturedImage']>(async () => null),
  } satisfies PixelsApi;
  return { api, listeners };
}
