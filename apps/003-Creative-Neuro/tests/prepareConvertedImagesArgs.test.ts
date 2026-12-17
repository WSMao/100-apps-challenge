/**
 * #253 review - `prepareConvertedImages` reads the model's call arguments through a validated parse: bad arguments
 * become an error entry (a tool error for the model), never a recognition. Fake recognizer, no network.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { prepareConvertedImages } from '../src/imageToGraphic/index.ts';
import type { ImageRecognizer } from '../src/ai/recognition/index.ts';

const store = useProjectStore;
let asked = 0;
const recognizer: ImageRecognizer = {
  async recognize() {
    asked++;
    throw new Error('should not be asked');
  },
};

beforeEach(() => {
  store.getState().resetToSeed();
  asked = 0;
});

describe('#253 convert_image_to_graphic arguments in the chat preparer', () => {
  it.each([
    ['an id that is not a string', { id: 7 }],
    ['a missing id', {}],
    ['an unknown target', { id: 'img-1', target: 'sketch' }],
    ['a target that is not a string', { id: 'img-1', target: 3 }],
  ])('%s becomes an error entry and nothing is recognized', async (_name, args) => {
    const prepared = await prepareConvertedImages({ calls: [{ name: 'convert_image_to_graphic', args }], store, recognizer });
    expect(prepared.conversions).toHaveLength(1);
    expect(prepared.conversions[0].ok).toBe(false);
    expect(asked).toBe(0);
  });
});
