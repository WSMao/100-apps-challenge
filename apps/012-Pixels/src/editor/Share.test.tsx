import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { fakePixels, image } from '../test/fakePixels';
import { Editor } from './Editor';

afterEach(cleanup);

it('shares the picture from the editor', async () => {
  const { api, listeners } = fakePixels();
  render(<Editor api={api} />);
  await act(async () => listeners.add(image(8, 6)));

  await act(async () => void fireEvent.click(screen.getByRole('button', { name: '分享' })));

  expect(api.shareImage).toHaveBeenCalledWith(
    expect.objectContaining({ width: 8, height: 6 }),
    expect.objectContaining({ format: 'png' }),
    expect.anything(),
  );
});

it('keeps the save folder chosen on the capture toolbar', async () => {
  const { api, listeners } = fakePixels();
  render(<Editor api={api} />);
  await act(async () => {});

  await act(async () => listeners.saveFolderChosen('/shots'));

  expect(JSON.parse(api.saveSettings.mock.lastCall![0]).saveFolder).toBe('/shots');
});
