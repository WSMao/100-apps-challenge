import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePixels, image } from '../test/fakePixels';
import { Editor } from './Editor';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 0, 5, 9, 7, 3));
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

/** An editor showing a 40x40 capture at its own size, with a red line drawn across y = 20. */
async function annotated() {
  const { api, listeners, inbox } = fakePixels();
  inbox.push(image(40, 40));
  await act(async () => void render(<Editor api={api} />));
  const canvas = screen.getByLabelText('截圖');
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 40, 40);
  canvas.setPointerCapture = () => {};
  draw(20);
  return { api, listeners };
}

function draw(y: number) {
  fireEvent.click(screen.getByRole('button', { name: '直線' }));
  const canvas = screen.getByLabelText('截圖');
  fireEvent.pointerDown(canvas, { clientX: 5, clientY: y, button: 0 });
  fireEvent.pointerUp(canvas, { clientX: 35, clientY: y, button: 0 });
}

const press = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole('button', { name })));
const pixelAt = (data: Uint8ClampedArray, x: number, y: number) =>
  [...data.slice((y * 40 + x) * 4, (y * 40 + x) * 4 + 4)];

describe('Editor output', () => {
  it('copies the capture with its annotations', async () => {
    const { api } = await annotated();

    await press('複製');

    const [copied] = api.copyImage.mock.calls[0];
    expect([copied.width, copied.height]).toEqual([40, 40]);
    expect(pixelAt(copied.data, 20, 20)).toEqual([229, 72, 77, 255]);
    expect(screen.getByRole('status').textContent).toBe('已複製到剪貼簿');
  });

  it('saves a new picture with Save As, suggesting the default folder and a free name', async () => {
    const { api } = await annotated();
    api.savedFileNames.mockResolvedValue(['Pixels_2026-01-05_09-07-03_1.png']);
    expect(screen.getByText('未存檔')).toBeTruthy();

    await press('更多存檔方式');
    await press('存檔');

    const [written, target] = api.saveImageAs.mock.calls[0];
    expect(pixelAt(written.data, 20, 20)).toEqual([229, 72, 77, 255]);
    expect(api.savedFileNames).toHaveBeenCalledWith(null);
    expect(target).toEqual({
      folder: null,
      name: 'Pixels_2026-01-05_09-07-03_2.png',
      format: 'png',
    });
    expect(screen.getByText('已存檔')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(
      '已存到 /elsewhere/Pixels_2026-01-05_09-07-03_2.png',
    );
  });

  it('saves again over the same file once it has one', async () => {
    const { api } = await annotated();
    await press('另存新檔');
    draw(30);

    await press('更多存檔方式');
    await press('存檔');

    expect(api.saveImageAs).toHaveBeenCalledOnce();
    expect(api.overwriteImage.mock.calls[0][1]).toBe('/elsewhere/Pixels_2026-01-05_09-07-03_1.png');
    expect(screen.getByText('已存檔')).toBeTruthy();
  });

  it('saves as JPG when that is chosen', async () => {
    const { api } = await annotated();
    fireEvent.change(screen.getByLabelText('格式'), { target: { value: 'jpg' } });

    await press('更多存檔方式');
    await press('存檔');

    expect(api.saveImageAs.mock.calls[0][1]).toMatchObject({
      name: 'Pixels_2026-01-05_09-07-03_1.jpg',
      format: 'jpg',
    });
  });

  it('marks it saved by Save As only if the dialog was not cancelled', async () => {
    const { api } = await annotated();
    api.saveImageAs.mockResolvedValueOnce(null);

    await press('另存新檔');
    expect(screen.getByText('未存檔')).toBeTruthy();

    await press('另存新檔');
    expect(api.saveImageAs.mock.calls[1][1].name).toBe('Pixels_2026-01-05_09-07-03_1.png');
    expect(screen.getByText('已存檔')).toBeTruthy();

    draw(30);
    expect(screen.getByText('未存檔')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('reports a failed save and leaves the document unsaved', async () => {
    const { api } = await annotated();
    api.saveImageAs.mockRejectedValue('disk full');

    await press('更多存檔方式');
    await press('存檔');

    expect(screen.getByRole('alert').textContent).toBe('存檔失敗：disk full');
    expect(screen.getByText('未存檔')).toBeTruthy();
  });

  it('does not start a second save while one is being written', async () => {
    const { api } = await annotated();
    let written = (_path: string) => {};
    api.saveImageAs.mockReturnValue(new Promise((resolve) => (written = resolve)));

    await press('另存新檔');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '另存新檔' }).disabled).toBe(true);
    await press('另存新檔');
    expect(api.saveImageAs).toHaveBeenCalledOnce();

    await act(async () => written('/pictures/a.png'));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '另存新檔' }).disabled).toBe(false);
  });
});
