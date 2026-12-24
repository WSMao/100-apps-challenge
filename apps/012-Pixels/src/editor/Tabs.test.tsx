import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
const dialog = () => screen.queryByRole('alertdialog');

async function open(...images: PixelImage[]) {
  const fake = fakePixels();
  fake.inbox.push(...images);
  await act(async () => void render(<Editor api={fake.api} />));
  return fake;
}

/** A line across the capture, which is shown at its own size. */
async function draw() {
  await press('直線');
  shown().getBoundingClientRect = () => new DOMRect(0, 0, shown().width, shown().height);
  shown().setPointerCapture = () => {};
  fireEvent.pointerDown(shown(), { clientX: 2, clientY: 2, button: 0 });
  fireEvent.pointerUp(shown(), { clientX: 30, clientY: 30, button: 0 });
}

describe('Editor tabs', () => {
  it('opens a tab for each image, including all those that were waiting', async () => {
    const { listeners } = await open(image(40, 40), image(50, 50));
    expect(tabs()).toEqual(['圖片 1', '圖片 2']);
    expect(shown().width).toBe(50);

    await show('圖片 1');
    expect(shown().width).toBe(40);

    await act(async () => listeners.add(image(60, 60)));
    expect(tabs()).toEqual(['圖片 1', '圖片 2', '圖片 3']);
    expect(shown().width).toBe(60);
    expect(screen.getByRole('tab', { name: '圖片 3' }).getAttribute('aria-selected')).toBe('true');
  });

  it('keeps undo and redo to the tab in view', async () => {
    await open(image(40, 40), image(50, 50));
    await draw();
    await show('圖片 1');
    expect(button('復原').disabled).toBe(true);
    await draw();
    await press('復原');

    await show('圖片 2');
    expect([button('復原').disabled, button('重做').disabled]).toEqual([false, true]);
    await show('圖片 1');
    expect([button('復原').disabled, button('重做').disabled]).toEqual([true, false]);
  });

  it('keeps text still being typed in its own tab when an image arrives', async () => {
    const { listeners } = await open(image(40, 40));
    await press('文字');
    shown().getBoundingClientRect = () => new DOMRect(0, 0, 40, 40);
    shown().setPointerCapture = () => {};
    fireEvent.pointerDown(shown(), { clientX: 2, clientY: 2, button: 0 });
    fireEvent.pointerUp(shown(), { clientX: 2, clientY: 2, button: 0 });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '甲' } });

    await act(async () => listeners.add(image(50, 50)));

    expect(screen.queryByRole('textbox')).toBeNull();
    expect(button('復原').disabled).toBe(true);
    await show('圖片 1');
    expect(button('復原').disabled).toBe(false);
  });

  it('marks the tab of a capture saved from its toolbar', async () => {
    const { listeners } = await open(image(40, 40), image(50, 50));

    await act(async () => listeners.captureSaved());

    await press('關閉 圖片 2');
    expect([dialog(), tabs().length]).toEqual([null, 1]);
    await press('關閉 圖片 1');
    expect(dialog()).not.toBeNull();
  });

  it('asks before closing a tab that was not saved', async () => {
    await open(image(40, 40));

    await press('關閉 圖片 1');
    expect(dialog()!.textContent).toContain('圖片 1');
    await press('取消');
    expect([dialog(), ...tabs()]).toEqual([null, '圖片 1']);

    await press('關閉 圖片 1');
    await press('不存檔並關閉');
    expect(tabs()).toEqual([]);
    expect(screen.getByText('尚無截圖')).toBeTruthy();
  });

  it('moves between the two buttons of a confirmation with the arrow keys', async () => {
    await open(image(40, 40));
    await press('關閉 圖片 1');
    const focused = () => document.activeElement?.textContent;
    expect(focused()).toBe('取消');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(focused()).toBe('不存檔並關閉');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(focused()).toBe('取消');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    await act(async () => void fireEvent.click(document.activeElement!));
    expect(tabs()).toEqual([]);
  });

  it('closes all tabs from a tab\'s menu, after asking, saying how many are unsaved', async () => {
    await open(image(40, 40), image(50, 50));
    fireEvent.contextMenu(screen.getByRole('tab', { name: '圖片 1' }), { clientX: 5, clientY: 5 });
    await act(async () => void fireEvent.click(screen.getByRole('menuitem', { name: '全部關閉' })));
    expect(dialog()!.textContent).toContain('其中 2 個尚未存檔');
    await press('取消');
    expect(tabs()).toEqual(['圖片 1', '圖片 2']);

    fireEvent.contextMenu(screen.getByRole('tab', { name: '圖片 2' }), { clientX: 5, clientY: 5 });
    await act(async () => void fireEvent.click(screen.getByRole('menuitem', { name: '全部關閉' })));
    await press('不存檔並全部關閉');
    expect(tabs()).toEqual([]);
  });

  it('saves every unsaved tab into one folder, asked for once, then closes them all', async () => {
    const { api } = await open(image(40, 40), image(50, 50));
    const closeAll = async () => {
      fireEvent.contextMenu(screen.getByRole('tab', { name: '圖片 1' }), { clientX: 5, clientY: 5 });
      await act(async () => void fireEvent.click(screen.getByRole('menuitem', { name: '全部關閉' })));
    };

    // No folder picked: nothing is saved, and the dialog stays.
    await closeAll();
    await press('全部存檔後關閉');
    expect(api.saveImage).not.toHaveBeenCalled();
    expect(tabs()).toEqual(['圖片 1', '圖片 2']);

    // One fails: the other is saved, every tab stays open, and the dialog says which.
    vi.mocked(api.pickFolder).mockResolvedValue('/out');
    vi.mocked(api.saveImage).mockRejectedValueOnce(new Error('disk full'));
    await press('全部存檔後關閉');
    expect(screen.getByRole('alert').textContent).toContain('圖片 1');
    expect(tabs()).toEqual(['圖片 1', '圖片 2']);

    await press('全部存檔後關閉');
    expect(api.pickFolder).toHaveBeenCalledTimes(3);
    expect(vi.mocked(api.saveImage).mock.calls.map(([, target]) => target.folder)).toEqual(['/out', '/out', '/out']);
    expect([dialog(), tabs()]).toEqual([null, []]);
  });

  it('keeps the toolbars, greyed out, with no picture to edit', async () => {
    await open();
    expect(tabs()).toEqual([]);
    // Greyed out by the fieldset around them, as the browser counts it.
    expect(button('矩形').matches(':disabled')).toBe(true);
    expect(button('另存新檔').matches(':disabled')).toBe(true);
  });

  it('closes a saved tab at once', async () => {
    await open(image(40, 40), image(50, 50));
    await press('更多存檔方式');
    await press('存檔');

    await press('關閉 圖片 2');

    expect([dialog(), ...tabs()]).toEqual([null, '圖片 1']);
    expect(shown().width).toBe(40);
  });

  it('keeps the keys from editing behind a confirmation', async () => {
    await open(image(40, 40));
    await draw();
    await press('關閉 圖片 1');

    fireEvent.keyDown(window, { key: 'z', metaKey: true });

    expect(button('復原').disabled).toBe(false);
  });
});

describe('Editor quitting', () => {
  it('tells the app whether anything is unsaved', async () => {
    const { api } = await open(image(40, 40));
    expect(api.setUnsaved).toHaveBeenLastCalledWith(true);

    await press('更多存檔方式');
    await press('存檔');

    expect(api.setUnsaved).toHaveBeenLastCalledWith(false);
  });

  it('asks before quitting with unsaved images, and can be cancelled', async () => {
    const { api, listeners } = await open(image(40, 40), image(50, 50));

    await act(async () => listeners.quitRequested());
    expect(dialog()!.textContent).toContain('2 張');
    await press('取消');
    expect(dialog()).toBeNull();
    expect(api.quit).not.toHaveBeenCalled();

    await act(async () => listeners.quitRequested());
    await press('結束');
    expect(api.quit).toHaveBeenCalledOnce();
  });

  it('quits straight away if everything has been saved meanwhile', async () => {
    const { api, listeners } = await open(image(40, 40));
    await press('更多存檔方式');
    await press('存檔');

    await act(async () => listeners.quitRequested());

    expect(dialog()).toBeNull();
    expect(api.quit).toHaveBeenCalledOnce();
  });
});
