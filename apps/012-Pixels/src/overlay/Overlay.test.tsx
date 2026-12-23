import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePixels, image } from '../test/fakePixels';
import { Overlay } from './Overlay';

beforeEach(() => {
  vi.stubGlobal('innerWidth', 400);
  vi.stubGlobal('innerHeight', 300);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function frozenOverlay(mode: 'region' | 'window' = 'region') {
  const { api, listeners } = fakePixels();
  render(<Overlay api={api} />);
  api.frozenFrame.mockResolvedValue(image(800, 600));
  await act(async () => listeners.frozen(mode));
  return { api, listeners, surface: screen.getByLabelText('截圖選取畫面') };
}

function drag(surface: HTMLElement, from: [number, number], to: [number, number]) {
  fireEvent.pointerDown(surface, { button: 0, clientX: from[0], clientY: from[1] });
  fireEvent.pointerMove(surface, { clientX: to[0], clientY: to[1] });
  fireEvent.pointerUp(surface, { button: 0, clientX: to[0], clientY: to[1] });
}

describe('Overlay', () => {
  it('reveals itself only once the frozen frame has arrived', async () => {
    const { api } = await frozenOverlay();

    expect(api.revealOverlay).toHaveBeenCalledTimes(1);
  });

  it('finishes a drag with the selection in image pixels', async () => {
    const { api, surface } = await frozenOverlay();

    drag(surface, [10, 20], [60, 50]);

    expect(api.finishSelection).toHaveBeenCalledWith({ x: 20, y: 40, width: 100, height: 60 });
  });

  it('keeps selecting after a click that did not drag', async () => {
    const { api, surface } = await frozenOverlay();

    drag(surface, [10, 20], [10, 20]);

    expect(api.finishSelection).not.toHaveBeenCalled();
  });

  it('cancels the capture on Escape', async () => {
    const { api } = await frozenOverlay();

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(api.cancelCapture).toHaveBeenCalledTimes(1);
  });
});

/** Frontmost first is Rust's job; the fake just answers for one window, in image pixels. */
const WINDOW = { x: 100, y: 80, width: 200, height: 120 };

async function hover(surface: HTMLElement, x: number, y: number) {
  await act(async () => {
    fireEvent.pointerMove(surface, { clientX: x, clientY: y });
  });
}

async function click(surface: HTMLElement, x: number, y: number) {
  await act(async () => {
    fireEvent.pointerDown(surface, { button: 0, clientX: x, clientY: y });
    fireEvent.pointerUp(surface, { button: 0, clientX: x, clientY: y });
  });
}

const pressSpace = () => act(async () => void fireEvent.keyDown(window, { code: 'Space', key: ' ' }));
const highlight = () => screen.queryByTestId('window-highlight');

describe('Overlay window capture', () => {
  it('frames the window under the pointer after Space', async () => {
    const { api, surface } = await frozenOverlay();
    api.windowAt.mockResolvedValue(WINDOW);
    await hover(surface, 60, 50);
    expect(highlight()).toBeNull();

    await pressSpace();

    expect(api.windowAt).toHaveBeenLastCalledWith({ x: 120, y: 100 });
    expect(highlight()?.style).toMatchObject({
      left: '50px',
      top: '40px',
      width: '100px',
      height: '60px',
    });
  });

  it('captures the whole window on a click', async () => {
    const { api, surface } = await frozenOverlay('window');
    api.windowAt.mockResolvedValue(WINDOW);

    await click(surface, 60, 50);

    expect(api.finishSelection).toHaveBeenCalledWith(WINDOW);
  });

  it('keeps waiting after a click where there is no window', async () => {
    const { api, surface } = await frozenOverlay('window');

    await click(surface, 60, 50);

    expect(api.finishSelection).not.toHaveBeenCalled();
    expect(highlight()).toBeNull();
  });

  it('goes back to region selection on a second Space', async () => {
    const { api, surface } = await frozenOverlay();
    api.windowAt.mockResolvedValue(WINDOW);
    await pressSpace();
    await hover(surface, 60, 50);

    await pressSpace();

    expect(highlight()).toBeNull();
    drag(surface, [10, 20], [60, 50]);
    expect(api.finishSelection).toHaveBeenCalledExactlyOnceWith({ x: 20, y: 40, width: 100, height: 60 });
  });

  it('starts the next capture in the mode it was asked for', async () => {
    const { api, listeners, surface } = await frozenOverlay('window');
    api.windowAt.mockResolvedValue(WINDOW);
    await hover(surface, 60, 50);

    await act(async () => listeners.frozen('region'));

    expect(highlight()).toBeNull();
  });
});
