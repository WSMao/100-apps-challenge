import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PixelImage } from '../ipc/pixels';
import { fakePixels } from '../test/fakePixels';
import { Whiteboard } from './Whiteboard';

afterEach(cleanup);

const board = () => screen.getByLabelText<HTMLCanvasElement>('白板');
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const press = (name: string) => act(async () => void fireEvent.click(button(name)));
const key = (init: KeyboardEventInit) => act(async () => void fireEvent.keyDown(window, init));

async function open() {
  const fake = fakePixels();
  await act(async () => void render(<Whiteboard api={fake.api} />));
  const session = async () => {
    await act(async () => fake.listeners.whiteboard({ width: 200, height: 100 }));
    // jsdom lays nothing out: a 2x screen, shown at half its pixel size.
    board().getBoundingClientRect = () => new DOMRect(0, 0, 100, 50);
    board().setPointerCapture = () => {};
  };
  await session();
  return { ...fake, session };
}

/** Drags across the middle of the screen, from x = 20 to x = 180 in image pixels. */
function draw() {
  const at = (clientX: number) => ({ clientX, clientY: 25, button: 0 });
  fireEvent.pointerDown(board(), at(10));
  fireEvent.pointerMove(board(), at(90));
  fireEvent.pointerUp(board(), at(90));
}

const alphaAt = (layer: PixelImage, x: number, y: number) =>
  layer.data[(y * layer.width + x) * 4 + 3];

/**
 * What Save hands over, as the opacity on the drawn line and away from it. The save is
 * made to fail, which leaves the board up to be drawn on further.
 */
async function saved(api: ReturnType<typeof fakePixels>['api']) {
  api.saveWhiteboard.mockRejectedValueOnce('only looking');
  await press('截圖');
  const [layer] = api.saveWhiteboard.mock.lastCall!;
  return {
    size: [layer.width, layer.height],
    onLine: alphaAt(layer, 100, 50),
    elsewhere: alphaAt(layer, 100, 10),
  };
}

describe('Whiteboard', () => {
  it('shows itself at the size of the screen once a session is ready', async () => {
    const { api } = await open();

    expect([board().width, board().height]).toEqual([200, 100]);
    expect(api.revealWhiteboard).toHaveBeenCalledOnce();
  });

  it('saves the drawings alone, on transparency, without its toolbar', async () => {
    const { api } = await open();

    draw();

    expect(await saved(api)).toEqual({ size: [200, 100], onLine: 255, elsewhere: 0 });
  });

  it('offers the editor\'s drawing tools, without mosaic, blur or crop', async () => {
    await open();

    for (const name of ['畫筆', '直線', '箭頭', '矩形', '文字', '螢光筆', '編號']) {
      expect(button(name)).toBeTruthy();
    }
    for (const name of ['馬賽克', '模糊', '裁切']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.queryByLabelText('強度')).toBeNull();
  });

  it('draws with each of the line tools', async () => {
    const { api } = await open();

    for (const name of ['直線', '箭頭', '螢光筆']) {
      await press(name);
      draw();
      expect((await saved(api)).onLine).toBeGreaterThan(0);
      await key({ key: 'z', metaKey: true });
    }
  });

  it('undoes and redoes with the buttons and the keys', async () => {
    const { api } = await open();
    draw();

    await press('復原');
    expect((await saved(api)).onLine).toBe(0);
    await press('重做');
    expect((await saved(api)).onLine).toBe(255);
    await key({ key: 'z', metaKey: true });
    expect((await saved(api)).onLine).toBe(0);
    await key({ key: 'y', ctrlKey: true });
    expect((await saved(api)).onLine).toBe(255);
  });

  it('closes on Escape and starts the next session empty', async () => {
    const { api, session } = await open();
    draw();

    await key({ key: 'Escape' });
    expect(api.closeWhiteboard).toHaveBeenCalledOnce();
    expect(screen.queryByLabelText('白板')).toBeNull();

    await session();
    expect(button('復原').disabled).toBe(true);
    expect((await saved(api)).onLine).toBe(0);
  });

  it('leaves Escape to a text box, which it only closes', async () => {
    const { api } = await open();
    await press('文字');
    draw();

    await act(async () => void fireEvent.keyDown(screen.getByLabelText('文字內容'), { key: 'Escape' }));

    expect(screen.queryByLabelText('文字內容')).toBeNull();
    expect(api.closeWhiteboard).not.toHaveBeenCalled();
  });

  it('saves text that is still being typed', async () => {
    const { api } = await open();
    await press('文字');
    draw();
    const box = screen.getByLabelText('文字內容');
    await act(async () => void fireEvent.change(box, { target: { value: 'WWWW' } }));

    // A real press on the button takes the focus from the box first.
    await act(async () => void fireEvent.blur(box));
    await press('截圖');

    const [layer] = api.saveWhiteboard.mock.lastCall!;
    expect(layer.data.some((value, i) => i % 4 === 3 && value > 0)).toBe(true);
  });

  it('captures the whole screen and stays up to be drawn on further', async () => {
    const { api } = await open();
    draw();

    await press('截圖');

    expect(api.saveWhiteboard.mock.lastCall![1]).toEqual({ part: undefined, keepOpen: true });
    expect(screen.getByLabelText('白板')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('已送到編輯器');
  });

  it('captures a region dragged out after choosing Region, in the drawing\'s pixels', async () => {
    const { api } = await open();
    await press('截圖範圍');
    await press('範圍');
    const area = screen.getByLabelText('拖出要截的範圍，Esc 取消');
    // Shown at half size: screen (10, 5)-(60, 30) is (20, 10)-(120, 60) in pixels.
    fireEvent.pointerDown(area, { clientX: 60, clientY: 30, button: 0 });
    fireEvent.pointerMove(area, { clientX: 30, clientY: 20, button: 0 });
    await act(async () => void fireEvent.pointerUp(area, { clientX: 10, clientY: 5, button: 0 }));

    expect(api.saveWhiteboard.mock.lastCall![1]).toEqual({ part: [20, 10, 120, 60], keepOpen: true });
    expect(screen.queryByLabelText('拖出要截的範圍，Esc 取消')).toBeNull();
  });

  it('stops choosing a region on Esc, leaving the whiteboard up', async () => {
    const { api } = await open();
    await press('截圖範圍');
    await press('範圍');

    await key({ key: 'Escape' });

    expect(screen.queryByLabelText('拖出要截的範圍，Esc 取消')).toBeNull();
    expect(screen.getByLabelText('白板')).toBeTruthy();
    expect(api.saveWhiteboard).not.toHaveBeenCalled();
    expect(api.closeWhiteboard).not.toHaveBeenCalled();
  });

  it('keeps the drawings and says why when saving fails', async () => {
    const { api } = await open();
    api.saveWhiteboard.mockRejectedValueOnce('screen 1 is gone');
    draw();

    await press('截圖');

    expect(screen.getByRole('alert').textContent).toBe('截圖失敗：screen 1 is gone');
    expect((await saved(api)).onLine).toBe(255);
  });
});
