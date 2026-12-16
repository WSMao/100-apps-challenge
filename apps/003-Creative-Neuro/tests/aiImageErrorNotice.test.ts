/**
 * #292 — What the generate dialog says when generating failed (spec #252): refused by the model, wrong Key,
 * quota used up and other failures each get a clear message, in both languages, never the developer hint.
 * Public seam: `aiImageErrorNotice(error, messages)`.
 */
import { describe, it, expect } from 'vitest';
import { AiProxyError } from '../src/ai/aiProxyClient.ts';
import { ImageRefusedError } from '../src/ai/image/index.ts';
import { aiImageErrorNotice } from '../src/components/aiImage/aiImageErrorNotice.ts';
import { en } from '../src/i18n/en.ts';
import { zhTW } from '../src/i18n/zh-TW.ts';

describe('#292 generate image error messages', () => {
  it('refused by the model, wrong Key, quota and other failures each get their own message', () => {
    const texts = [
      aiImageErrorNotice(new ImageRefusedError('blocked: developer hint', 'IMAGE_SAFETY'), en),
      aiImageErrorNotice(new AiProxyError('invalid-key', 'developer hint'), en),
      aiImageErrorNotice(new AiProxyError('quota-exceeded', 'developer hint'), en),
      aiImageErrorNotice(new Error('developer hint'), en),
    ].map((notice) => notice.text);

    expect(new Set(texts).size).toBe(4);
    expect(texts[0]).toMatch(/refused|declined|no image/i);
    expect(texts[1]).toMatch(/Key/);
    expect(texts[2]).toMatch(/quota|limit/i);
    for (const text of texts) expect(text).not.toContain('developer hint');
  });

  it('no Key carries the setup steps', () => {
    const notice = aiImageErrorNotice(new AiProxyError('no-key', 'developer hint'), en);
    expect(notice.setup?.steps.length).toBeGreaterThan(0);
  });

  it('follows the interface language', () => {
    const refused = new ImageRefusedError('blocked', 'SAFETY');
    expect(aiImageErrorNotice(refused, zhTW).text).not.toBe(aiImageErrorNotice(refused, en).text);
    expect(aiImageErrorNotice(refused, zhTW).text).toMatch(/[一-鿿]/);
  });
});
