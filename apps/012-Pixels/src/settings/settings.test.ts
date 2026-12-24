import { describe, expect, it } from 'vitest';
import { defaultSettings, parseSettings } from './settings';

describe('parseSettings', () => {
  it('starts from the platform defaults when there is no file', () => {
    expect(parseSettings(null, 'macos')).toEqual({
      shortcuts: {
        region: 'Super+Shift+Digit4',
        window: null,
        fullScreen: 'Super+Shift+Digit3',
        ruler: null,
        protractor: null,
        crosshair: null,
        colorPicker: null,
        whiteboard: null,
      },
      destinationModifiers: { clipboard: 'ctrl', toolbar: 'alt' },
      saveFolder: null,
      filenamePattern: 'Pixels_{date}_{time}_{n}',
      format: 'png',
      autostart: false,
      language: 'system',
      style: { color: '#e5484d', width: 6, fontSize: 24 },
      palette: [],
    });
    expect(parseSettings(null, 'windows').shortcuts).toMatchObject({
      region: 'Control+Shift+Digit4',
      fullScreen: 'Control+Shift+Digit3',
    });
  });

  it('fills every missing field, nested ones too, and keeps what is there', () => {
    const file = JSON.stringify({
      shortcuts: { region: null, ruler: 'Alt+KeyR' },
      format: 'jpg',
      style: { width: 12 },
      swatches: ['#123456'],
    });

    const settings = parseSettings(file, 'macos');

    expect(settings.shortcuts).toMatchObject({
      region: null,
      ruler: 'Alt+KeyR',
      fullScreen: 'Super+Shift+Digit3',
    });
    expect(settings.style).toEqual({ color: '#e5484d', width: 12, fontSize: 24 });
    expect(settings.format).toBe('jpg');
    // Fields this version does not know survive a save.
    expect(settings).toHaveProperty('swatches', ['#123456']);
  });

  it('keeps only the colors in the palette', () => {
    const file = JSON.stringify({ palette: ['#AB12CD', 'red', 7, '#12345', '#0a0B0c'] });

    expect(parseSettings(file, 'macos').palette).toEqual(['#AB12CD', '#0a0B0c']);
    expect(parseSettings('{"palette":"#AB12CD"}', 'macos').palette).toEqual([]);
  });

  it.each(['not json', '[]', '3', 'null'])('falls back to the defaults for %s', (file) => {
    expect(parseSettings(file, 'macos')).toEqual(defaultSettings('macos'));
  });

  it('replaces values of the wrong type or out of range', () => {
    const file = JSON.stringify({
      format: 'bmp',
      language: 'fr',
      autostart: 'yes',
      shortcuts: { region: 4 },
      destinationModifiers: { clipboard: 'hyper', toolbar: 'shift' },
    });

    const settings = parseSettings(file, 'macos');

    expect(settings.format).toBe('png');
    expect(settings.autostart).toBe(false);
    expect(settings.language).toBe('system');
    expect(settings.shortcuts.region).toBe('Super+Shift+Digit4');
    expect(settings.destinationModifiers).toEqual({ clipboard: 'ctrl', toolbar: 'shift' });
  });
});

it('keeps the strength of mosaic and blur, when the file has a usable one', () => {
  const styleWith = (strength: unknown) =>
    parseSettings(JSON.stringify({ style: { strength } }), 'macos').style;

  expect(styleWith(32).strength).toBe(32);
  expect(styleWith(-1).strength).toBeUndefined();
});
