import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Modifier } from '../settings/settings';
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

function overlay(file: string | null = null) {
  const { api, listeners } = fakePixels();
  api.loadSettings.mockResolvedValue(file);
  api.frozenFrame.mockResolvedValue(image(800, 600));
  render(<Overlay api={api} />);
  return { api, listeners };
}

async function select(release: object, hotkey: Modifier[] = [], file: string | null = null) {
  const { api, listeners } = overlay(file);
  await act(async () => listeners.frozen({ x: 0, y: 0 }, 'region', hotkey));
  const surface = screen.getByLabelText('截圖選取畫面');
  fireEvent.pointerDown(surface, { button: 0, clientX: 10, clientY: 20 });
  await act(async () => {
    fireEvent.pointerUp(surface, { button: 0, clientX: 60, clientY: 50, ...release });
  });
  return { api, listeners, surface };
}

const RECT = { x: 20, y: 40, width: 100, height: 60 };
const toolbar = () => screen.queryByRole('toolbar', { name: '截圖工具列' });

describe('where a selection goes', () => {
  it('copies when Ctrl is held on release', async () => {
    const { api } = await select({ ctrlKey: true });

    expect(api.finishSelection).toHaveBeenCalledWith(RECT, { copy: true, show: 'none' });
    expect(toolbar()).toBeNull();
  });

  it('ignores a modifier that is part of the capture shortcut', async () => {
    const { api } = await select({ ctrlKey: true }, ['ctrl', 'shift']);

    expect(api.finishSelection).toHaveBeenCalledWith(RECT, { copy: false, show: 'editor' });
  });

  it('follows the configured modifier', async () => {
    const file = JSON.stringify({ destinationModifiers: { clipboard: 'meta', toolbar: 'shift' } });

    const { api } = await select({ metaKey: true }, [], file);

    expect(api.finishSelection).toHaveBeenCalledWith(RECT, { copy: true, show: 'none' });
  });

  it('accepts the secondary button that macOS reports for a Ctrl click', async () => {
    const { api } = await select({ ctrlKey: true, button: 2 });

    expect(api.finishSelection).toHaveBeenCalledWith(RECT, { copy: true, show: 'none' });
  });

  it('keeps the context menu away', async () => {
    const { surface } = await select({ ctrlKey: true });

    expect(fireEvent.contextMenu(surface)).toBe(false);
  });

  it('sends a picked window the same way', async () => {
    const { api, listeners } = overlay();
    api.windowAt.mockResolvedValue(RECT);
    await act(async () => listeners.frozen({ x: 0, y: 0 }, 'window'));

    await act(async () => {
      fireEvent.pointerUp(screen.getByLabelText('截圖選取畫面'), { button: 0, ctrlKey: true });
    });

    expect(api.finishSelection).toHaveBeenCalledWith(RECT, { copy: true, show: 'none' });
  });
});

describe('a full screen capture with a modifier held', () => {
  it('copies without ever showing the overlay', async () => {
    const { api, listeners } = overlay();

    await act(async () => listeners.screenFrozen(['meta', 'shift'], ['ctrl', 'meta', 'shift']));

    expect(api.finishSelection).toHaveBeenCalledWith(null, { copy: true, show: 'none' });
    expect(api.frozenFrame).not.toHaveBeenCalled();
    expect(api.revealOverlay).not.toHaveBeenCalled();
  });

  it('shows the toolbar over the whole screen', async () => {
    const { api, listeners } = overlay();

    await act(async () => listeners.screenFrozen(['meta', 'shift'], ['alt', 'meta', 'shift']));

    expect(api.finishSelection).toHaveBeenCalledWith(null, { copy: false, show: 'toolbar' });
    expect(toolbar()).not.toBeNull();
  });
});

describe('the capture toolbar', () => {
  const withToolbar = (file: string | null = null) => select({ altKey: true }, [], file);
  const press = (name: string) =>
    act(async () => void fireEvent.click(screen.getByRole('button', { name })));

  it('appears beside the selection, which goes to the editor in the background', async () => {
    const { api } = await withToolbar();

    expect(api.finishSelection).toHaveBeenCalledWith(RECT, { copy: false, show: 'toolbar' });
    expect(toolbar()).not.toBeNull();
  });

  it('shares the selected pixels', async () => {
    const { api } = await withToolbar();

    await press('分享');

    const [shared, target] = api.shareImage.mock.calls[0]!;
    expect(shared).toMatchObject({ width: 100, height: 60 });
    expect(target.name).toMatch(/^Pixels_.*\.png$/);
  });

  it('saves as, with the configured folder, then closes', async () => {
    const { api } = await withToolbar(JSON.stringify({ saveFolder: '/shots', format: 'jpg' }));

    await press('另存新檔');

    expect(api.saveImageAs).toHaveBeenCalledWith(
      expect.objectContaining({ width: 100, height: 60 }),
      expect.objectContaining({ folder: '/shots', format: 'jpg' }),
    );
    expect(api.cancelCapture).toHaveBeenCalled();
    expect(toolbar()).toBeNull();
    expect(api.captureSaved).toHaveBeenCalled();
  });

  it('stays when save as is cancelled', async () => {
    const { api } = await withToolbar();
    api.saveImageAs.mockResolvedValue(null);

    await press('另存新檔');

    expect(toolbar()).not.toBeNull();
    expect(api.captureSaved).not.toHaveBeenCalled();
  });

  it('says why saving failed', async () => {
    const { api } = await withToolbar();
    api.saveImageAs.mockRejectedValue('disk full');

    await press('另存新檔');

    expect(screen.getByRole('alert').textContent).toBe('存檔失敗：disk full');
  });

  it('chooses the default save folder from the menu beside save as', async () => {
    const { api } = await withToolbar();
    api.pickFolder.mockResolvedValue('/shots');

    await press('預設存檔位置');
    await press('選擇資料夾…');

    expect(api.setSaveFolder).toHaveBeenCalledWith('/shots');
    await press('另存新檔');
    expect(api.saveImageAs.mock.calls[0]![1].folder).toBe('/shots');
  });

  it('goes back to the default folder', async () => {
    const { api } = await withToolbar(JSON.stringify({ saveFolder: '/shots' }));

    await press('預設存檔位置');
    await press('改回預設資料夾');

    expect(api.setSaveFolder).toHaveBeenCalledWith(null);
  });

  it('closes on Escape, and a press on it does not start a selection', async () => {
    const { api } = await withToolbar();

    fireEvent.pointerDown(toolbar()!, { button: 0, clientX: 5, clientY: 5 });
    fireEvent.pointerUp(toolbar()!, { button: 0, clientX: 90, clientY: 90 });
    expect(api.finishSelection).toHaveBeenCalledTimes(1);
    await act(async () => void fireEvent.keyDown(window, { key: 'Escape' }));

    expect(api.cancelCapture).toHaveBeenCalled();
    expect(toolbar()).toBeNull();
  });
});
