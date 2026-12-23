import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, describe, expect, it } from 'vitest';
import { tauriPixels } from './pixels';

afterEach(clearMocks);

describe('tauriPixels', () => {
  it('decodes a binary image: little-endian width and height, then raw RGBA', async () => {
    mockIPC((command) => {
      if (command === 'captured_image') {
        return new Uint8Array([2, 0, 0, 0, 1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8]).buffer;
      }
    });

    const image = await tauriPixels.capturedImage();

    expect(image).toMatchObject({ width: 2, height: 1 });
    expect([...image!.data]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('reports no image when the body is empty', async () => {
    mockIPC(() => new ArrayBuffer(0));

    expect(await tauriPixels.frozenFrame()).toBeNull();
  });

  it('asks Rust for the window under an image pixel', async () => {
    const window = { x: 4, y: 4, width: 10, height: 8 };
    mockIPC((command, args) => {
      if (command === 'window_at') {
        expect(args).toEqual({ x: 5, y: 6 });
        return window;
      }
    });

    expect(await tauriPixels.windowAt({ x: 5, y: 6 })).toEqual(window);
  });
});
