/**
 * #317 — `pnpm dev` uses one fixed port and fails when it is taken (ADR-0011 point 6): the sign-in
 * is remembered per web address, so a silently changed port would mean signing in again.
 */
import { describe, it, expect } from 'vitest';
import config from '../vite.config.ts';

describe('#317 dev server port', () => {
  it('uses a fixed port and does not move to another one when it is busy', () => {
    expect(config.server?.port).toBe(5173);
    expect(config.server?.strictPort).toBe(true);
  });
});
