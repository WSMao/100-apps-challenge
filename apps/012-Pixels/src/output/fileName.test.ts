import { describe, expect, it } from 'vitest';
import { fileName } from './fileName';

// Local time, as the user reads it.
const now = new Date(2026, 0, 5, 9, 7, 3);

describe('fileName', () => {
  it('fills in the date, the time and a serial number', () => {
    expect(fileName('Pixels_{date}_{time}_{n}', now, [], 'png')).toBe(
      'Pixels_2026-01-05_09-07-03_1.png',
    );
  });

  it('takes the next serial number that is free, whatever the letter case', () => {
    const existing = ['shot_1.png', 'SHOT_2.PNG'];

    expect(fileName('Shot_{n}', now, existing, 'png')).toBe('Shot_3.png');
  });

  it('numbers a repeated name when the rule has no serial', () => {
    expect(fileName('shot', now, [], 'jpg')).toBe('shot.jpg');
    expect(fileName('shot', now, ['shot.jpg'], 'jpg')).toBe('shot (2).jpg');
    expect(fileName('shot', now, ['shot.jpg', 'shot (2).jpg'], 'jpg')).toBe('shot (3).jpg');
  });

  it('keeps characters a file name cannot hold out of the result', () => {
    expect(fileName('a/b\\c:d*e?f"g<h>i|j', now, [], 'png')).toBe('a-b-c-d-e-f-g-h-i-j.png');
  });
});
