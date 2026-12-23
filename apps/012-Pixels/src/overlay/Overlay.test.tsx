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

async function frozenOverlay() {
  const { api, listeners } = fakePixels();
  render(<Overlay api={api} />);
  api.frozenFrame.mockResolvedValue(image(800, 600));
  await act(async () => listeners.frozen());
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
