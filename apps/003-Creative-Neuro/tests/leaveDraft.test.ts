/**
 * #137 / #171 — Leaving a draft with content (switch / new / open / import) asks: save, don't save,
 * or cancel. The dialog and ⌘S are injected; the decision logic is the public seam.
 */

import { describe, it, expect } from 'vitest';
import { leaveCurrentProject, needsLeaveReminder } from '../src/workspace/leaveDraft.ts';

describe('#171 when to remind', () => {
  it('for any draft with content, edited in this tab or not', () => {
    expect(needsLeaveReminder({ locationKind: 'draft', nodeCount: 1 })).toBe(true);
  });

  it('not for an empty draft', () => {
    expect(needsLeaveReminder({ locationKind: 'draft', nodeCount: 0 })).toBe(false);
  });

  it('not for a project saved as a local file', () => {
    expect(needsLeaveReminder({ locationKind: 'file', nodeCount: 5 })).toBe(false);
  });
});

describe('#137 leaving the current project', () => {
  const run = async (
    remind: boolean,
    choice: 'save' | 'discard' | 'cancel',
    saveResult: 'saved' | 'cancelled' | 'downloaded' | 'failed' = 'saved'
  ) => {
    const calls = { asked: 0, saved: 0 };
    const proceed = await leaveCurrentProject({
      needsReminder: () => remind,
      ask: async () => {
        calls.asked += 1;
        return choice;
      },
      save: async () => {
        calls.saved += 1;
        return saveResult;
      },
    });
    return { proceed, ...calls };
  };

  it('goes ahead without asking when no reminder is needed', async () => {
    expect(await run(false, 'cancel')).toEqual({ proceed: true, asked: 0, saved: 0 });
  });

  it('cancel stays on the project', async () => {
    expect(await run(true, 'cancel')).toEqual({ proceed: false, asked: 1, saved: 0 });
  });

  it("don't save leaves it as a draft and goes ahead", async () => {
    expect(await run(true, 'discard')).toEqual({ proceed: true, asked: 1, saved: 0 });
  });

  it('save goes ahead once it is saved (or downloaded)', async () => {
    expect(await run(true, 'save', 'saved')).toEqual({ proceed: true, asked: 1, saved: 1 });
    expect((await run(true, 'save', 'downloaded')).proceed).toBe(true);
  });

  it('save stays on the project when saving was cancelled or failed', async () => {
    expect((await run(true, 'save', 'cancelled')).proceed).toBe(false);
    expect((await run(true, 'save', 'failed')).proceed).toBe(false);
  });
});
