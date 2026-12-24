import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, describe, expect, it } from 'vitest';
import { tauriPixels } from './pixels';

afterEach(clearMocks);

describe('tauriPixels', () => {
  it('decodes a binary image: little-endian width and height, then raw RGBA', async () => {
    mockIPC((command) => {
      if (command === 'take_image') {
        return new Uint8Array([2, 0, 0, 0, 1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8]).buffer;
      }
    });

    const image = await tauriPixels.takeImage();

    expect(image).toMatchObject({ width: 2, height: 1 });
    expect([...image!.data]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('reports no image when the body is empty', async () => {
    mockIPC(() => new ArrayBuffer(0));

    expect(await tauriPixels.frozenFrame()).toBeNull();
  });

  // What Rust reads: the length of the JSON, the JSON, then the image in its binary form.
  function parse(body: Uint8Array) {
    const length = new DataView(body.buffer, body.byteOffset).getUint32(0, true);
    return {
      meta: JSON.parse(new TextDecoder().decode(body.subarray(4, 4 + length))),
      image: [...body.subarray(4 + length)],
    };
  }

  const dot = { width: 1, height: 1, data: new Uint8ClampedArray([9, 8, 7, 6]) };
  const wire = [1, 0, 0, 0, 1, 0, 0, 0, 9, 8, 7, 6];
  const target = { folder: '/圖片', name: '截圖.png', format: 'png' } as const;

  it('sends the image to the clipboard, save and save as commands', async () => {
    const calls: [string, ReturnType<typeof parse>][] = [];
    mockIPC((command, body) => {
      calls.push([command, parse(body as Uint8Array)]);
      return command === 'save_image' ? '/圖片/截圖.png' : null;
    });

    await tauriPixels.copyImage(dot);
    expect(await tauriPixels.saveImage(dot, target)).toBe('/圖片/截圖.png');
    expect(await tauriPixels.saveImageAs(dot, target)).toBeNull();

    expect(calls).toEqual([
      ['copy_image', { meta: null, image: wire }],
      ['save_image', { meta: target, image: wire }],
      ['save_image_as', { meta: target, image: wire }],
    ]);
  });

  it('tells Rust whether anything is unsaved, and to quit', async () => {
    const calls: unknown[] = [];
    mockIPC((command, args) => void calls.push([command, args]));

    await tauriPixels.setUnsaved(true);
    await tauriPixels.quit();

    expect(calls).toEqual([
      ['set_unsaved', { unsaved: true }],
      ['quit', {}],
    ]);
  });

  it('asks which names a folder already holds', async () => {
    mockIPC((command, args) =>
      command === 'saved_file_names' ? [`${(args as { folder: string }).folder}.png`] : [],
    );

    expect(await tauriPixels.savedFileNames('a')).toEqual(['a.png']);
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
