/**
 * Reminding the user to save a draft before leaving it (#137).
 *
 * Only a draft this tab edited since opening it is worth a reminder (every older project is a
 * draft, so asking on every switch would be noise). In-app departures (switch, new, open, import)
 * ask "save / don't save / cancel"; closing the tab can only trigger the browser's own warning.
 */

import { useSyncExternalStore } from 'react';
import type { ProjectLocation } from '../types/index.ts';

export type LeaveChoice = 'save' | 'discard' | 'cancel';
type SaveOutcome = 'saved' | 'downloaded' | 'cancelled' | 'failed' | 'not-ready';

export function needsLeaveReminder({
  locationKind,
  editedSinceOpened,
}: {
  locationKind: ProjectLocation['kind'];
  editedSinceOpened: boolean;
}): boolean {
  return locationKind === 'draft' && editedSinceOpened;
}

/** Resolves to whether to go ahead and leave the current project. */
export async function leaveCurrentProject({
  needsReminder,
  ask,
  save,
}: {
  needsReminder: () => boolean;
  ask: () => Promise<LeaveChoice>;
  save: () => Promise<SaveOutcome>;
}): Promise<boolean> {
  if (!needsReminder()) return true;
  const choice = await ask();
  if (choice === 'cancel') return false;
  if (choice === 'discard') return true; // stays a draft (and counts down once closed)
  const outcome = await save();
  return outcome === 'saved' || outcome === 'downloaded';
}

// ---------------------------------------------------------------------------
// The dialog: a pending question the React component answers
// ---------------------------------------------------------------------------

let pending: { projectName: string; answer: (choice: LeaveChoice) => void } | null = null;
const listeners = new Set<() => void>();
const notifyListeners = () => listeners.forEach((listener) => listener());

function askLeaveChoice(projectName: string): Promise<LeaveChoice> {
  pending?.answer('cancel');
  return new Promise((resolve) => {
    pending = {
      projectName,
      answer: (choice) => {
        pending = null;
        notifyListeners();
        resolve(choice);
      },
    };
    notifyListeners();
  });
}

export function useLeaveQuestion() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => pending
  );
}

// ---------------------------------------------------------------------------
// Browser wiring
// ---------------------------------------------------------------------------

async function currentNeedsReminder(): Promise<() => boolean> {
  const [{ useProjectStore }, { getProjectTabs }] = await Promise.all([
    import('../store/projectStore.ts'),
    import('./projectTabs.ts'),
  ]);
  const tabs = await getProjectTabs();
  return () =>
    needsLeaveReminder({
      locationKind: useProjectStore.getState().projectLocation.kind,
      editedSinceOpened: tabs.hasEditsSinceOpened(),
    });
}

/** Call before replacing this tab's project; resolves to whether to go ahead. */
export async function confirmLeavingCurrentProject(): Promise<boolean> {
  const [{ useProjectStore }, { getProjectFiles }] = await Promise.all([
    import('../store/projectStore.ts'),
    import('./projectFiles.ts'),
  ]);
  return leaveCurrentProject({
    needsReminder: await currentNeedsReminder(),
    ask: () => askLeaveChoice(useProjectStore.getState().project.name),
    save: async () => (await getProjectFiles()).save(),
  });
}

/** Closing the tab: only the browser's own "leave site?" warning can be shown. */
export async function warnBeforeClosingEditedDraft(): Promise<void> {
  const needsReminder = await currentNeedsReminder();
  window.addEventListener('beforeunload', (event) => {
    if (!needsReminder()) return;
    event.preventDefault();
    event.returnValue = '';
  });
}
