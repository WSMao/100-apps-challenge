// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '../editor/Editor';
import { fakePixels, image } from '../test/fakePixels';
import { systemLanguage } from '../test/language';

afterEach(cleanup);

async function start(file: string | null = null) {
  const fake = fakePixels();
  fake.api.loadSettings.mockResolvedValue(file);
  await act(async () => void render(<Editor api={fake.api} />));
  return fake;
}

const choose = (label: string, value: string) =>
  act(async () => void fireEvent.change(screen.getByLabelText(label), { target: { value } }));

describe('interface language', () => {
  it('follows an English system', async () => {
    systemLanguage('en-US');

    await start();

    expect(screen.getByText('No screenshot yet')).toBeTruthy();
  });

  it('switches at once when a language is chosen in the settings, and remembers it', async () => {
    const { api, listeners } = await start();
    await act(async () => listeners.openSettings());

    await choose('語言', 'en');

    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Region capture shortcut' })).toBeTruthy();
    expect(screen.getByText('No screenshot yet')).toBeTruthy();
    expect(JSON.parse(api.saveSettings.mock.lastCall![0]).language).toBe('en');
    expect(api.setLanguage).toHaveBeenLastCalledWith('en');

    await choose('Language', 'system');

    expect(screen.getByRole('dialog', { name: '設定' })).toBeTruthy();
    expect(api.setLanguage).toHaveBeenLastCalledWith('zh-TW');
  });

  it('starts in the saved language, whatever the system uses', async () => {
    const { api } = await start('{"language":"en"}');

    expect(screen.getByText('No screenshot yet')).toBeTruthy();
    expect(api.setLanguage).toHaveBeenLastCalledWith('en');
  });
});

describe('in English, nothing is left in Chinese', () => {
  /** Every piece of text and accessible name on the page. */
  const words = () =>
    [
      document.body.textContent,
      ...[...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')),
    ].join(' ');

  it('in the tabs and what is asked before an image is lost', async () => {
    systemLanguage('en-US');
    const { api, listeners } = fakePixels();
    api.takeImage.mockResolvedValueOnce(image(20, 10));
    await act(async () => void render(<Editor api={api} />));
    const press = (name: string) =>
      act(async () => void fireEvent.click(screen.getByRole('button', { name })));

    expect(screen.getByRole('tab').textContent).toBe('Image 1');
    await press('Close Image 1');
    expect(words()).not.toMatch(/\p{Script=Han}/u);
    await press('Cancel');
    await act(async () => listeners.quitRequested());
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(words()).not.toMatch(/\p{Script=Han}/u);
  });

  it('in the editor, its settings and the permission guide', async () => {
    systemLanguage('en-US');
    const { api, listeners } = fakePixels();
    api.takeImage.mockResolvedValueOnce(image(20, 10));
    await act(async () => void render(<Editor api={api} />));
    await act(async () => listeners.permissionRequired());
    await act(async () => listeners.openSettings());
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Copy' })));

    expect(screen.getByRole('status').textContent).toBe('Copied to the clipboard');
    // The language picker names each language in its own words.
    expect(words().replace('繁體中文', '')).not.toMatch(/\p{Script=Han}/u);
  });
});
