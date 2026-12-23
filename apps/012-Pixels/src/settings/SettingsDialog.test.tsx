import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '../editor/Editor';
import { fakePixels, image } from '../test/fakePixels';

afterEach(cleanup);

/** The system screenshot shortcuts all turned off. */
const SYSTEM_OFF = JSON.stringify(
  Object.fromEntries([28, 29, 30, 31].map((id) => [id, { enabled: false }])),
);

async function start(prepare?: (fake: ReturnType<typeof fakePixels>) => void) {
  const fake = fakePixels();
  prepare?.(fake);
  await act(async () => void render(<Editor api={fake.api} />));
  return fake;
}

async function open(prepare?: (fake: ReturnType<typeof fakePixels>) => void) {
  const fake = await start(prepare);
  await act(async () => fake.listeners.openSettings());
  return fake;
}

const dialog = () => screen.getByRole('dialog', { name: '設定' });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string | RegExp) => act(async () => void fireEvent.click(button(name)));
const choose = (label: string, value: string) =>
  act(async () => void fireEvent.change(screen.getByLabelText(label), { target: { value } }));
const keyDown = (init: KeyboardEventInit) =>
  act(async () => void fireEvent.keyDown(window, init));
const saved = (api: ReturnType<typeof fakePixels>['api']) =>
  JSON.parse(api.saveSettings.mock.lastCall![0]);

describe('shortcuts', () => {
  it('registers the saved ones at startup, without rewriting the file', async () => {
    const { api } = await start(({ api }) =>
      api.loadSettings.mockResolvedValue('{"shortcuts":{"ruler":"Alt+KeyR"}}'),
    );

    expect(api.applyShortcuts).toHaveBeenLastCalledWith(
      expect.objectContaining({ ruler: 'Alt+KeyR', region: 'Super+Shift+Digit4' }),
      ['ctrl', 'alt'],
    );
    expect(api.saveSettings).not.toHaveBeenCalled();
    expect(api.setAutostart).not.toHaveBeenCalled();
  });

  it('opens from the tray and closes again', async () => {
    await open();
    expect(dialog()).toBeTruthy();
    expect(button('範圍截圖快捷鍵').textContent).toBe('Shift+Cmd+4');
    expect(button('像素尺快捷鍵').textContent).toBe('未設定');

    await click('完成');

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('binds a shortcut to the color picker', async () => {
    const { api } = await open();

    await click('取色器快捷鍵');
    await keyDown({ code: 'KeyC', altKey: true });

    expect(saved(api).shortcuts.colorPicker).toBe('Alt+KeyC');
  });

  it('marks the ones that could not be registered', async () => {
    await open(({ api }) =>
      api.applyShortcuts.mockResolvedValue([{ action: 'fullScreen', error: 'taken' }]),
    );

    const marked = within(dialog()).getByRole('alert');
    expect(marked.textContent).toContain('註冊失敗');
    expect(marked.closest('li')!.textContent).toContain('全螢幕截圖');
  });

  it('records a new one with the registered ones suspended, then saves it', async () => {
    const { api } = await open();

    await click('像素尺快捷鍵');
    expect(api.applyShortcuts).toHaveBeenLastCalledWith({}, ['ctrl', 'alt']);

    await keyDown({ code: 'AltLeft', altKey: true });
    await keyDown({ code: 'KeyR', altKey: true });

    expect(button('像素尺快捷鍵').textContent).toBe('Option+R');
    expect(saved(api).shortcuts.ruler).toBe('Alt+KeyR');
    expect(api.applyShortcuts).toHaveBeenLastCalledWith(
      expect.objectContaining({ ruler: 'Alt+KeyR' }),
      ['ctrl', 'alt'],
    );
  });

  it('keeps the old one on Escape, and unbinds on request', async () => {
    const { api } = await open();

    await click('範圍截圖快捷鍵');
    await keyDown({ code: 'Escape', key: 'Escape' });
    expect(button('範圍截圖快捷鍵').textContent).toBe('Shift+Cmd+4');
    expect(api.saveSettings).not.toHaveBeenCalled();
    expect(api.applyShortcuts).toHaveBeenLastCalledWith(
      expect.objectContaining({ region: 'Super+Shift+Digit4' }),
      ['ctrl', 'alt'],
    );

    await click('清除範圍截圖快捷鍵');
    expect(saved(api).shortcuts.region).toBeNull();
    expect(api.applyShortcuts).toHaveBeenLastCalledWith(
      expect.objectContaining({ region: null }),
      ['ctrl', 'alt'],
    );
  });

  it('registers again with a changed destination modifier', async () => {
    const { api } = await open();

    await choose('複製的修飾鍵', 'shift');

    expect(api.applyShortcuts).toHaveBeenLastCalledWith(expect.any(Object), ['shift', 'alt']);
  });

  it('records into one field at a time', async () => {
    const { api } = await open();

    await click('像素尺快捷鍵');
    await act(async () => void fireEvent.pointerDown(button('量角器快捷鍵')));
    await click('量角器快捷鍵');
    await keyDown({ code: 'KeyP', altKey: true });

    expect(saved(api).shortcuts).toMatchObject({ ruler: null, protractor: 'Alt+KeyP' });
  });
});

describe('macOS system screenshot shortcuts', () => {
  const guideButton = () => screen.queryByRole('button', { name: '打開鍵盤快速鍵設定' });

  it('explains how to turn them off, and opens the settings page', async () => {
    const { api } = await open();

    expect(dialog().textContent).toContain('鍵盤快速鍵… > 截圖');
    expect(screen.getByRole('figure').textContent).toContain('Cmd+Shift+3');
    await click('打開鍵盤快速鍵設定');

    expect(api.openKeyboardSettings).toHaveBeenCalledOnce();
  });

  it('says nothing once they are off, checking again on return to the window', async () => {
    const { api } = await open();
    api.systemScreenshotHotkeys.mockResolvedValue(SYSTEM_OFF);

    await act(async () => void fireEvent.focus(window));

    expect(guideButton()).toBeNull();
  });

  it('never appears on Windows', async () => {
    await open(({ api }) => void (api.platform = 'windows'));

    expect(guideButton()).toBeNull();
    expect(button('全螢幕截圖快捷鍵').textContent).toBe('Ctrl+Shift+3');
  });
});

describe('destination modifiers', () => {
  it('warns when a capture shortcut already holds one', async () => {
    await open(({ api }) => void (api.platform = 'windows'));

    expect(dialog().textContent).toContain('全螢幕截圖的 Ctrl+Shift+3 已包含 Ctrl');
  });

  it('warns when adding one gives a macOS system shortcut', async () => {
    await open();

    expect(dialog().textContent).toContain('Ctrl+Shift+Cmd+3 是系統截圖快捷鍵');
  });

  it('saves a choice, swapping when it is already used by the other one', async () => {
    const { api } = await open();

    await choose('複製的修飾鍵', 'shift');
    expect(saved(api).destinationModifiers).toEqual({ clipboard: 'shift', toolbar: 'alt' });

    await choose('顯示工具列的修飾鍵', 'shift');
    expect(saved(api).destinationModifiers).toEqual({ clipboard: 'alt', toolbar: 'shift' });
  });
});

describe('output and startup', () => {
  it('saves the folder, naming rule and format', async () => {
    const { api } = await open(({ api }) => api.pickFolder.mockResolvedValue('/shots'));
    expect(dialog().textContent).toContain('圖片資料夾中的 Pixels（預設）');

    await click('選擇資料夾…');
    expect(dialog().textContent).toContain('/shots');
    await choose('檔名規則', 'shot-{date}');
    await choose('預設格式', 'jpg');

    expect(saved(api)).toMatchObject({
      saveFolder: '/shots',
      filenamePattern: 'shot-{date}',
      format: 'jpg',
    });

    await click('改回預設資料夾');
    expect(saved(api).saveFolder).toBeNull();
  });

  it('turns launch at login on and off, showing what the system has', async () => {
    const { api } = await open(({ api }) => api.autostartEnabled.mockResolvedValue(true));
    const box = () => screen.getByLabelText<HTMLInputElement>('開機時自動啟動');
    expect(box().checked).toBe(true);

    await act(async () => void fireEvent.click(box()));

    expect(api.setAutostart).toHaveBeenLastCalledWith(false);
    expect(box().checked).toBe(false);
    expect(saved(api).autostart).toBe(false);
  });

  it('reports a refusal to change launch at login and leaves it as it was', async () => {
    await open(({ api }) => api.setAutostart.mockRejectedValue('not allowed'));
    const box = () => screen.getByLabelText<HTMLInputElement>('開機時自動啟動');

    await act(async () => void fireEvent.click(box()));

    expect(box().checked).toBe(false);
    expect(dialog().textContent).toContain('無法變更開機自動啟動：not allowed');
  });
});

describe('the last used style', () => {
  const pressed = (name: string) => button(name).getAttribute('aria-pressed');

  it('is restored in the editor and saved when changed', async () => {
    const { api } = await start(({ api, inbox }) => {
      inbox.push(image(20, 20));
      api.loadSettings.mockResolvedValue('{"style":{"color":"#0090ff","width":12}}');
    });
    expect(pressed('藍色')).toBe('true');
    expect(screen.getByLabelText<HTMLSelectElement>('粗細').value).toBe('12');

    await click('綠色');

    expect(saved(api).style).toEqual({ color: '#30a46c', width: 12, fontSize: 24 });
  });

  it('includes the font size', async () => {
    const { api } = await start(({ inbox }) => inbox.push(image(20, 20)));

    await choose('字級', '48');

    expect(saved(api).style.fontSize).toBe(48);
  });

  it('is not undone by keys pressed in the dialog', async () => {
    const { api } = await open(({ inbox }) => inbox.push(image(20, 20)));

    const event = new KeyboardEvent('keydown', { key: 'Backspace', cancelable: true });
    await act(async () => void window.dispatchEvent(event));

    expect(event.defaultPrevented).toBe(false);
    expect(api.saveSettings).not.toHaveBeenCalled();
  });
});
