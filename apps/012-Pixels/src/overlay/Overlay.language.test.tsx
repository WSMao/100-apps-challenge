// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fakePixels } from '../test/fakePixels';
import { Overlay } from './Overlay';

afterEach(cleanup);

describe('the overlay language', () => {
  it('starts from the saved setting and follows later changes', async () => {
    const { api, listeners } = fakePixels();
    api.loadSettings.mockResolvedValue('{"language":"en"}');

    await act(async () => void render(<Overlay api={api} />));
    expect(screen.getByLabelText('Screenshot selection')).toBeTruthy();

    await act(async () => listeners.language('zh-TW'));
    expect(screen.getByLabelText('截圖選取畫面')).toBeTruthy();
  });
});
