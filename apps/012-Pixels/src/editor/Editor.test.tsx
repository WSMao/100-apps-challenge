import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fakePixels, image } from '../test/fakePixels';
import { Editor } from './Editor';

afterEach(cleanup);

const shown = () => screen.getByLabelText<HTMLCanvasElement>('截圖');

describe('Editor', () => {
  it('says so while there is no capture yet', async () => {
    const { api } = fakePixels();

    await act(async () => void render(<Editor api={api} />));

    expect(screen.getByText('尚無截圖')).toBeTruthy();
  });

  it('shows each completed capture at its own pixel size', async () => {
    const { api, listeners } = fakePixels();
    await act(async () => void render(<Editor api={api} />));

    api.capturedImage.mockResolvedValue(image(120, 80));
    await act(async () => listeners.completed());
    expect([shown().width, shown().height]).toEqual([120, 80]);

    api.capturedImage.mockResolvedValue(image(30, 40));
    await act(async () => listeners.completed());
    expect([shown().width, shown().height]).toEqual([30, 40]);
  });

  it('shows a capture that finished before the editor loaded', async () => {
    const { api } = fakePixels();
    api.capturedImage.mockResolvedValue(image(5, 6));

    await act(async () => void render(<Editor api={api} />));

    expect([shown().width, shown().height]).toEqual([5, 6]);
  });

  it('reports a failed capture and clears the report on the next success', async () => {
    const { api, listeners } = fakePixels();
    await act(async () => void render(<Editor api={api} />));

    await act(async () => listeners.failed('no screen at (0, 0)'));
    expect(screen.getByRole('alert').textContent).toBe('截圖失敗：no screen at (0, 0)');

    api.capturedImage.mockResolvedValue(image(2, 2));
    await act(async () => listeners.completed());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('explains a missing screen recording permission and offers the settings page', async () => {
    const { api, listeners } = fakePixels();
    await act(async () => void render(<Editor api={api} />));
    expect(screen.queryByRole('button', { name: '打開系統設定' })).toBeNull();

    await act(async () => listeners.permissionRequired());
    expect(screen.getByRole('alert').textContent).toContain('螢幕錄製');
    expect(screen.getByRole('alert').textContent).toContain('重新啟動 Pixels');

    await act(async () => screen.getByRole('button', { name: '打開系統設定' }).click());
    expect(api.openScreenRecordingSettings).toHaveBeenCalledOnce();
  });
});

describe('Editor annotating', () => {
  // jsdom lays nothing out, so the canvas is given its on-screen box by hand: a 200x100
  // capture shown at half size.
  async function open() {
    const { api, listeners } = fakePixels();
    api.capturedImage.mockResolvedValue(image(200, 100));
    await act(async () => void render(<Editor api={api} />));
    shown().getBoundingClientRect = () => new DOMRect(0, 0, 100, 50);
    // Synthetic events carry no active pointer to capture.
    shown().setPointerCapture = () => {};
    return { api, listeners };
  }

  function drag(from: [number, number], to: [number, number]) {
    const at = ([clientX, clientY]: [number, number]) => ({ clientX, clientY, button: 0 });
    fireEvent.pointerDown(shown(), at(from));
    fireEvent.pointerMove(shown(), at(to));
    fireEvent.pointerUp(shown(), at(to));
  }

  const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
  const press = (name: string) => fireEvent.click(button(name));
  const key = (init: KeyboardEventInit) => fireEvent.keyDown(window, init);
  // Each enabled history button is a step that can be taken.
  const history = () => [!button('復原').disabled, !button('重做').disabled];
  const selected = () => !button('刪除').disabled;

  it.each(['箭頭', '直線', '矩形'])('draws with the %s tool and undoes it', async (tool) => {
    await open();
    expect(history()).toEqual([false, false]);

    press(tool);
    drag([10, 10], [60, 40]);

    expect([selected(), ...history()]).toEqual([true, true, false]);
    press('復原');
    expect([selected(), ...history()]).toEqual([false, false, true]);
  });

  it('selects, moves and deletes an annotation', async () => {
    await open();
    press('直線');
    drag([10, 10], [60, 10]);
    press('選取');

    drag([90, 45], [90, 45]);
    expect(selected()).toBe(false);
    drag([30, 10], [30, 30]);
    expect(selected()).toBe(true);
    drag([80, 45], [80, 45]);
    drag([30, 30], [30, 30]);
    expect(selected()).toBe(true);

    key({ key: 'Backspace' });
    expect(selected()).toBe(false);
    expect(history()).toEqual([true, false]);
  });

  it('restyles the selection, and styles what is drawn next', async () => {
    await open();
    press('直線');
    drag([10, 10], [60, 10]);

    press('藍色');
    fireEvent.change(screen.getByLabelText('粗細'), { target: { value: '12' } });
    expect(button('藍色').getAttribute('aria-pressed')).toBe('true');

    press('復原');
    press('復原');
    press('復原');
    expect(history()).toEqual([false, true]);
  });

  it.each([
    ['macOS', { metaKey: true }, { key: 'Z', metaKey: true, shiftKey: true }],
    ['Windows', { ctrlKey: true }, { key: 'y', ctrlKey: true }],
  ])('undoes and redoes with the %s keys', async (_, undoModifier, redoKey) => {
    await open();
    press('矩形');
    drag([10, 10], [60, 40]);

    key({ key: 'z', ...undoModifier });
    expect(history()).toEqual([false, true]);
    key(redoKey);
    expect(history()).toEqual([true, false]);
  });

  it('starts a new document for the next capture', async () => {
    const { api, listeners } = await open();
    press('直線');
    drag([10, 10], [60, 10]);

    api.capturedImage.mockResolvedValue(image(20, 20));
    await act(async () => listeners.completed());

    expect([selected(), ...history()]).toEqual([false, false, false]);
  });
});
