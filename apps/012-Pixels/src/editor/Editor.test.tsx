import { act, cleanup, render, screen } from '@testing-library/react';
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
