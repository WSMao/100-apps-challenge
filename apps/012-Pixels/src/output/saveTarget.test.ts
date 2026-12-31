import { describe, expect, it } from 'vitest';
import { saveTarget } from './saveTarget';

describe('saveTarget', () => {
  const settings = { saveFolder: '/shots', filenamePattern: 'shot_{n}', format: 'jpg' as const };

  it('names a file from the settings, past the names already taken', () => {
    expect(saveTarget(settings, ['shot_1.jpg'])).toEqual({
      folder: '/shots',
      name: 'shot_2.jpg',
      format: 'jpg',
    });
  });
});
