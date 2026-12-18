/**
 * Review fix (#135): a lazily created controller must be created once, even when the first
 * callers arrive together (App start-up and a status hook both ask for it).
 */

import { describe, it, expect } from 'vitest';
import { lazySingleton } from '../src/workspace/lazySingleton.ts';

describe('lazySingleton', () => {
  it('creates once for concurrent first calls and shares the instance', async () => {
    let created = 0;
    const controller = lazySingleton(async () => {
      created += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { id: created };
    });

    expect(controller.peek()).toBeNull();
    const [a, b, c] = await Promise.all([controller.get(), controller.get(), controller.get()]);
    expect(created).toBe(1);
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(controller.peek()).toBe(a);
  });

  it('retries creation after a failed attempt', async () => {
    let attempts = 0;
    const controller = lazySingleton(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('boom');
      return 'ok';
    });

    await expect(controller.get()).rejects.toThrow('boom');
    await expect(controller.get()).resolves.toBe('ok');
  });
});
