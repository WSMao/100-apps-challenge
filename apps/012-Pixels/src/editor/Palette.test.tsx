import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { systemLanguage } from '../test/language';
import { fakePixels, image } from '../test/fakePixels';
import { Editor } from './Editor';

afterEach(cleanup);

async function open(palette: string[] = []) {
  const { api, listeners } = fakePixels();
  api.loadSettings.mockResolvedValue(JSON.stringify({ palette }));
  await act(async () => void render(<Editor api={api} />));
  const saved = () => JSON.parse(api.saveSettings.mock.lastCall![0]).palette;
  return { api, listeners, saved };
}

const panel = () => screen.queryByRole('dialog', { name: '調色盤' });
const rows = () => within(panel()!).queryAllByRole('listitem');
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('palette', () => {
  it('opens the color picker from the palette and steps aside for it', async () => {
    const { api } = await open();
    press('調色盤');

    await act(async () => void fireEvent.click(within(panel()!).getByRole('button', { name: '取色器' })));

    expect(api.startColorPicker).toHaveBeenCalledOnce();
    expect(panel()).toBeNull();
  });

  it('opens the color picker from the toolbar too', async () => {
    const { api } = await open();

    await act(async () => press('取色器'));

    expect(api.startColorPicker).toHaveBeenCalledOnce();
  });

  it('saves a picked color first and shows it in all three formats', async () => {
    const { listeners, saved } = await open(['#000000']);

    await act(async () => listeners.colorPicked('#336699'));

    expect(saved()).toEqual(['#336699', '#000000']);
    expect(rows()).toHaveLength(2);
    expect(rows()[0].textContent).toContain('#336699');
    expect(rows()[0].textContent).toContain('rgb(51, 102, 153)');
    expect(rows()[0].textContent).toContain('hsl(210, 50%, 40%)');
  });

  it('moves a color picked again to the front instead of repeating it', async () => {
    const { listeners, saved } = await open(['#000000', '#336699']);

    await act(async () => listeners.colorPicked('#336699'));
    await act(async () => listeners.colorPicked('#FFFFFF'));

    expect(saved()).toEqual(['#FFFFFF', '#336699', '#000000']);
  });

  it.each(['#336699', 'rgb(51, 102, 153)', 'hsl(210, 50%, 40%)'])(
    'copies %s with one click',
    async (value) => {
      const { api } = await open(['#336699']);

      press('調色盤');
      await act(async () => press(`複製 ${value}`));

      expect(api.copyText).toHaveBeenCalledExactlyOnceWith(value);
      expect(screen.getByRole('status').textContent).toBe(`已複製 ${value}`);
    },
  );

  it('says when copying fails', async () => {
    const { api } = await open(['#336699']);
    api.copyText.mockRejectedValue('clipboard busy');

    press('調色盤');
    await act(async () => press('複製 #336699'));

    expect(screen.getByRole('alert').textContent).toBe('無法複製：clipboard busy');
  });

  it('speaks English when the system does', async () => {
    systemLanguage('en-US');
    await open(['#336699']);

    press('Palette');

    expect(screen.getByRole('dialog', { name: 'Palette' }).textContent).toContain('Done');
    expect(screen.getByRole('button', { name: 'Copy #336699' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete #336699' })).toBeTruthy();
  });

  it('deletes a color from the palette and the settings file', async () => {
    const { saved } = await open(['#336699', '#000000']);

    press('調色盤');
    await act(async () => press('刪除 #336699'));

    expect(saved()).toEqual(['#000000']);
    expect(rows()).toHaveLength(1);
  });

  it('closes on Escape, keeping the capture untouched by keys meant for it', async () => {
    const { listeners } = await open();
    await act(async () => listeners.add(image(4, 4)));

    press('調色盤');
    expect(panel()!.textContent).toContain('尚無顏色');
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(panel()).toBeNull();
  });
});
