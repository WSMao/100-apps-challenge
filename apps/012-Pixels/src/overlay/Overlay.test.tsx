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

async function frozenOverlay(cursor = { x: 400, y: 300 }) {
  const { api, listeners } = fakePixels();
  render(<Overlay api={api} />);
  api.frozenFrame.mockResolvedValue(image(800, 600));
  await act(async () => listeners.frozen(cursor));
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
    expect(api.finishSelection).toHaveBeenCalledWith({ x: 20, y: 40, width: 101, height: 58 });
  });

  it('nudges the cursor before a drag, so the selection can start on any pixel', async () => {
    const { api, surface } = await frozenOverlay();

    fireEvent.pointerMove(surface, { clientX: 10, clientY: 20 });
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.pointerDown(surface, { button: 0, clientX: 10, clientY: 20 });
    fireEvent.pointerUp(surface, { button: 0, clientX: 60, clientY: 50 });

    expect(api.finishSelection).toHaveBeenCalledWith({ x: 19, y: 41, width: 100, height: 60 });
  });

  it('does not bank arrow presses against the edge of the screen', async () => {
    const { surface } = await frozenOverlay();

    fireEvent.pointerMove(surface, { clientX: 0, clientY: 20 });
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });

    expect(screen.getByText('1, 40')).toBeDefined();
  });
});
