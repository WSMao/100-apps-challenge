import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PixelImage } from '../ipc/pixels';
import { fakePixels, image } from '../test/fakePixels';
import { Editor } from './Editor';

afterEach(cleanup);

const shown = () => screen.getByLabelText<HTMLCanvasElement>('截圖');
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const press = (name: string) => act(async () => void fireEvent.click(button(name)));
const tabs = () => screen.queryAllByRole('tab').map((t) => t.textContent);
const show = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole('tab', { name })));
const alert = () => screen.queryByRole('alert')?.textContent ?? null;

/** A file named after the size it decodes to; any other name cannot be decoded. */
const file = (name: string) => new File(['x'], name, { type: 'image/png' });
async function decode({ name }: Blob & { name?: string }): Promise<PixelImage> {
  const size = /^(\d+)x(\d+)/.exec(name ?? '');
  if (!size) throw new Error('not an image');
  return image(Number(size[1]), Number(size[2]));
}

async function open(...images: PixelImage[]) {
  const fake = fakePixels();
  fake.inbox.push(...images);
  await act(async () => void render(<Editor api={fake.api} decode={decode} />));
  return fake;
}

const paste = (...files: File[]) =>
  act(async () => void fireEvent.paste(document.body, { clipboardData: { files } }));

const drop = (target: Element, files: File[], at = { clientX: 0, clientY: 0 }) => {
  const event = new MouseEvent('drop', { bubbles: true, cancelable: true, ...at });
  Object.defineProperty(event, 'dataTransfer', { value: { files, types: ['Files'] } });
  return act(async () => void fireEvent(target, event));
};

/** The canvas is shown at its own size. */
function atOwnSize() {
  shown().getBoundingClientRect = () => new DOMRect(0, 0, shown().width, shown().height);
  shown().setPointerCapture = () => {};
}

/** Drags on the canvas with the select tool. */
function dragFrom(from: [number, number], to: [number, number]) {
  atOwnSize();
  fireEvent.pointerDown(shown(), { clientX: from[0], clientY: from[1], button: 0 });
  fireEvent.pointerUp(shown(), { clientX: to[0], clientY: to[1], button: 0 });
}

describe('pasting', () => {
  it('makes the clipboard image the base of a new blank tab', async () => {
    await open(image(40, 40));
    await press('新分頁');
    expect(tabs()).toEqual(['圖片 1', '圖片 2']);
    expect(screen.queryByLabelText('截圖')).toBeNull();

    await paste(file('70x50.png'));

    expect([shown().width, shown().height]).toEqual([70, 50]);
    expect(button('復原').disabled).toBe(true);
    expect(screen.getByText('未存檔')).toBeTruthy();
  });

  it('opens a tab for it when there is none', async () => {
    await open();

    await paste(file('70x50.png'));

    expect(tabs()).toEqual(['圖片 1']);
    expect(shown().width).toBe(70);
  });

  it('layers it over a base, selected, to be moved, deleted and undone', async () => {
    await open(image(100, 100));

    await paste(file('20x20.png'));

    expect(shown().width).toBe(100);
    expect([button('復原').disabled, shown().dataset.selection]).toEqual([false, '1']);
    await act(async () => void fireEvent.keyDown(window, { key: 'Backspace' }));
    expect(shown().dataset.selection).toBe('0');
    await press('復原');
    // It sits in the middle, from 40 to 60: dragging it is one more step.
    dragFrom([50, 50], [70, 70]);
    await press('復原');
    expect(button('復原').disabled).toBe(false);
    await press('復原');
    expect(button('復原').disabled).toBe(true);
  });

  it('says so when the clipboard holds no image, and changes nothing', async () => {
    await open(image(40, 40));

    await paste();

    expect(alert()).toBe('剪貼簿裡沒有圖片');
    expect(button('復原').disabled).toBe(true);
    await paste(file('20x20.png'));
    expect(alert()).toBeNull();
  });

  it('says so when the image cannot be decoded, and changes nothing', async () => {
    await open(image(40, 40));

    await paste(file('broken.png'));

    expect(alert()).toBe('無法讀取「broken.png」，不是可用的圖片');
    expect(button('復原').disabled).toBe(true);
  });

  it('is left to the text box while text is being typed', async () => {
    await open(image(40, 40));
    await press('文字');
    dragFrom([2, 2], [2, 2]);

    await act(async () => {
      fireEvent.paste(screen.getByRole('textbox'), { clipboardData: { files: [] } });
    });

    expect(alert()).toBeNull();
  });
});

describe('dropping files', () => {
  it('opens a tab for each file dropped on the tab bar', async () => {
    await open(image(40, 40));

    await drop(screen.getByRole('tablist'), [file('50x50.png'), file('60x60.gif')]);

    expect(tabs()).toEqual(['圖片 1', '圖片 2', '圖片 3']);
    expect(shown().width).toBe(60);
    expect(button('復原').disabled).toBe(true);
    await show('圖片 1');
    expect(button('復原').disabled).toBe(true);
  });

  it('layers a file dropped on the picture where it was let go', async () => {
    await open(image(100, 100));
    atOwnSize();

    await drop(shown(), [file('10x10.png')], { clientX: 20, clientY: 20 });
    await act(async () => void fireEvent.keyDown(window, { key: 'Backspace' }));
    await press('復原');
    dragFrom([90, 90], [90, 90]);
    expect(shown().dataset.selection).toBe('0');
    dragFrom([20, 20], [20, 20]);
    expect(shown().dataset.selection).toBe('1');
  });

  it('keeps the files it can read and names those it cannot', async () => {
    await open();

    await drop(screen.getByRole('tablist'), [file('notes.txt'), file('50x50.png')]);

    expect(tabs()).toEqual(['圖片 1']);
    expect(alert()).toBe('無法讀取「notes.txt」，不是可用的圖片');
  });

  it('keeps the webview from opening a dragged file itself', async () => {
    await open(image(40, 40));
    const over = new Event('dragover', { bubbles: true, cancelable: true });
    Object.defineProperty(over, 'dataTransfer', { value: { files: [], types: ['Files'] } });

    fireEvent(shown(), over);

    expect(over.defaultPrevented).toBe(true);
  });
});
