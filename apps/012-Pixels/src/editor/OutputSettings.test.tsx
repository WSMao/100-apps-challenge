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

const press = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole('button', { name })));

async function editor(file: object | null = null) {
  const { api, listeners, inbox } = fakePixels();
  inbox.push(image(40, 40));
  api.loadSettings.mockResolvedValue(file && JSON.stringify(file));
  await act(async () => void render(<Editor api={api} />));
  return { api, listeners };
}

describe('Editor output follows the settings', () => {
  it('saves with the folder, file name pattern and format of the settings file', async () => {
    const { api } = await editor({ saveFolder: '/shots', filenamePattern: 'Shot_{n}', format: 'jpg' });

    await press('更多存檔方式');
    await press('存檔');

    expect(api.savedFileNames).toHaveBeenCalledWith('/shots');
    expect(api.saveImageAs.mock.calls[0][1]).toEqual({
      folder: '/shots',
      name: 'Shot_1.jpg',
      format: 'jpg',
    });
  });

  it('applies what is changed in the settings dialog to the next save', async () => {
    const { api, listeners } = await editor();
    api.pickFolder.mockResolvedValue('/picked');
    fireEvent.change(screen.getByLabelText('格式'), { target: { value: 'png' } });

    await act(async () => listeners.openSettings());
    await press('選擇資料夾…');
    fireEvent.change(screen.getByLabelText('檔名規則'), { target: { value: 'New_{date}' } });
    fireEvent.change(screen.getByLabelText('預設格式'), { target: { value: 'jpg' } });
    await press('完成');
    await press('更多存檔方式');
    await press('存檔');

    expect(api.saveImageAs.mock.calls[0][1]).toEqual({
      folder: '/picked',
      name: 'New_2026-01-05.jpg',
      format: 'jpg',
    });
  });
});
