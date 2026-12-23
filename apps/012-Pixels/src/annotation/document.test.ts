import { describe, expect, it } from 'vitest';
import { createDocument } from './document';

describe('annotation document', () => {
  it('starts as the captured image with no annotations', () => {
    const base = { width: 1, height: 1, data: new Uint8ClampedArray([9, 8, 7, 255]) };

    const document = createDocument(base);

    expect(document.base).toBe(base);
    expect(document.annotations).toEqual([]);
  });
});
