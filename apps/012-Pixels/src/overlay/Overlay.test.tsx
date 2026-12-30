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

async function frozenOverlay(cursor: { x: number; y: number } | null = { x: 400, y: 300 }, mode: 'region' | 'window' = 'region') {
  const { api, listeners } = fakePixels();
  render(<Overlay api={api} />);
  api.frozenFrame.mockResolvedValue(image(800, 600));
  await act(async () => listeners.frozen(cursor, mode));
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

    expect(api.finishSelection).toHaveBeenCalledWith({ x: 20, y: 40, width: 100, height: 60 }, { copy: false, show: 'editor' });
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

  it('shows guides across the screen and the magnifier at the cursor as soon as it freezes', async () => {
    await frozenOverlay({ x: 200, y: 150 });

    expect(screen.getByTestId('guide-vertical').style.left).toBe('25%');
    expect(screen.getByTestId('guide-horizontal').style.top).toBe('25%');
    expect(screen.getByText('200, 150')).toBeDefined();
  });

  it('follows the pointer, in image pixels', async () => {
    const { surface } = await frozenOverlay();

    fireEvent.pointerMove(surface, { clientX: 100, clientY: 30 });

    expect(screen.getByText('200, 60')).toBeDefined();
    expect(screen.getByTestId('guide-vertical').style.left).toBe('25%');
  });

  it('shows the size of the selection while dragging', async () => {
    const { surface } = await frozenOverlay();

    fireEvent.pointerDown(surface, { button: 0, clientX: 10, clientY: 20 });
    fireEvent.pointerMove(surface, { clientX: 60, clientY: 50 });

    expect(screen.getByText('100 × 60')).toBeDefined();
  });

  it('nudges the dragged corner by one image pixel per arrow key, and keeps it on release', async () => {
    const { api, surface } = await frozenOverlay();

    fireEvent.pointerDown(surface, { button: 0, clientX: 10, clientY: 20 });
    fireEvent.pointerMove(surface, { clientX: 60, clientY: 50 });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    fireEvent.keyDown(window, { key: 'ArrowUp' });

    expect(screen.getByText('101 × 58')).toBeDefined();
    fireEvent.pointerUp(surface, { button: 0, clientX: 60, clientY: 50 });
    expect(api.finishSelection).toHaveBeenCalledWith({ x: 20, y: 40, width: 101, height: 58 }, { copy: false, show: 'editor' });
  });

  it('nudges the cursor before a drag, so the selection can start on any pixel', async () => {
    const { api, surface } = await frozenOverlay();

    fireEvent.pointerMove(surface, { clientX: 10, clientY: 20 });
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.pointerDown(surface, { button: 0, clientX: 10, clientY: 20 });
    fireEvent.pointerUp(surface, { button: 0, clientX: 60, clientY: 50 });

    expect(api.finishSelection).toHaveBeenCalledWith({ x: 19, y: 41, width: 100, height: 60 }, { copy: false, show: 'editor' });
  });

  it('does not bank arrow presses against the edge of the screen', async () => {
    const { surface } = await frozenOverlay();

    fireEvent.pointerMove(surface, { clientX: 0, clientY: 20 });
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });

    expect(screen.getByText('1, 40')).toBeDefined();
  });
});

/** Frontmost first is Rust's job; the fake just answers for one window, in image pixels. */
const WINDOW = { x: 100, y: 90, width: 200, height: 120 };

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
      left: '12.5%',
      top: '15%',
      width: '25%',
      height: '20%',
    });
  });

  it('frames the window under the cursor as soon as it opens, without crosshair or loupe', async () => {
    const { api, listeners } = fakePixels();
    render(<Overlay api={api} />);
    api.frozenFrame.mockResolvedValue(image(800, 600));
    api.windowAt.mockResolvedValue(WINDOW);

    await act(async () => listeners.frozen({ x: 150, y: 90 }, 'window'));

    expect(api.windowAt).toHaveBeenCalledWith({ x: 150, y: 90 });
    expect(highlight()).not.toBeNull();
    expect(screen.queryByTestId('guide-vertical')).toBeNull();
  });

  it('captures the whole window on a click', async () => {
    const { api, surface } = await frozenOverlay({ x: 0, y: 0 }, 'window');
    api.windowAt.mockResolvedValue(WINDOW);

    await click(surface, 60, 50);

    expect(api.finishSelection).toHaveBeenCalledWith(WINDOW, { copy: false, show: 'editor' });
  });

  it('keeps waiting after a click where there is no window', async () => {
    const { api, surface } = await frozenOverlay({ x: 0, y: 0 }, 'window');

    await click(surface, 60, 50);

    expect(api.finishSelection).not.toHaveBeenCalled();
    expect(highlight()).toBeNull();
  });

  it('shows the window capture cursor while Space has it picking windows', async () => {
    const { surface } = await frozenOverlay();
    expect(surface.classList.contains('window-mode')).toBe(false);

    await pressSpace();
    expect(surface.classList.contains('window-mode')).toBe(true);

    await pressSpace();
    expect(surface.classList.contains('window-mode')).toBe(false);
  });

  it('goes back to region selection on a second Space', async () => {
    const { api, surface } = await frozenOverlay();
    api.windowAt.mockResolvedValue(WINDOW);
    await pressSpace();
    await hover(surface, 60, 50);

    await pressSpace();

    expect(highlight()).toBeNull();
    drag(surface, [10, 20], [60, 50]);
    expect(api.finishSelection).toHaveBeenCalledExactlyOnceWith({ x: 20, y: 40, width: 100, height: 60 }, { copy: false, show: 'editor' });
  });

  it('starts the next capture in the mode it was asked for', async () => {
    const { api, listeners, surface } = await frozenOverlay({ x: 0, y: 0 }, 'window');
    api.windowAt.mockResolvedValue(WINDOW);
    await hover(surface, 60, 50);

    await act(async () => listeners.frozen({ x: 0, y: 0 }, 'region'));

    expect(highlight()).toBeNull();
  });
});

describe('Overlay on a screen without the cursor', () => {
  const guides = () => screen.queryByTestId('guide-vertical');

  it('shows no crosshair until the pointer comes over it', async () => {
    const { surface } = await frozenOverlay(null);
    expect(guides()).toBeNull();

    fireEvent.pointerMove(surface, { clientX: 60, clientY: 50 });

    expect(guides()).not.toBeNull();
  });

  it('drops the crosshair when the pointer leaves for another screen', async () => {
    const { surface } = await frozenOverlay();
    expect(guides()).not.toBeNull();

    fireEvent.pointerLeave(surface);

    expect(guides()).toBeNull();
  });

  it('keeps a drag that has started when the pointer leaves', async () => {
    const { api, surface } = await frozenOverlay();
    fireEvent.pointerDown(surface, { button: 0, clientX: 10, clientY: 20 });
    fireEvent.pointerLeave(surface);

    fireEvent.pointerUp(surface, { button: 0, clientX: 60, clientY: 50 });

    expect(api.finishSelection).toHaveBeenCalledWith({ x: 20, y: 40, width: 100, height: 60 }, { copy: false, show: 'editor' });
  });

  it('lets go of its frame when the capture ends on another screen', async () => {
    const { listeners, surface } = await frozenOverlay();

    await act(async () => listeners.overlayHidden());
    fireEvent.pointerMove(surface, { clientX: 60, clientY: 50 });

    expect(guides()).toBeNull();
  });
});

describe('Overlay across quick captures', () => {
  it('ignores the frame of a capture that a newer one has replaced', async () => {
    const { api, listeners } = fakePixels();
    render(<Overlay api={api} />);
    let first: (frame: ReturnType<typeof image>) => void = () => {};
    api.frozenFrame
      .mockImplementationOnce(() => new Promise((resolve) => (first = resolve)))
      .mockResolvedValueOnce(image(800, 600));

    await act(async () => listeners.frozen({ x: 10, y: 10 }));
    await act(async () => listeners.frozen({ x: 20, y: 20 }));
    await act(async () => first(image(100, 50)));

    expect(api.revealOverlay).toHaveBeenCalledTimes(1);
  });
});
