/**
 * The "save before leaving?" dialog's state (#137, split out in #177): one pending question that the
 * React component answers. Asking again answers the previous question with "cancel".
 */

import { observableValue, useObservable } from '../utils/observableValue.ts';
import type { LeaveChoice } from './leaveDraft.ts';

export interface LeaveQuestion {
  projectName: string;
  answer: (choice: LeaveChoice) => void;
}

const pending = observableValue<LeaveQuestion | null>(null);

export function askLeaveChoice(projectName: string): Promise<LeaveChoice> {
  pending.get()?.answer('cancel');
  return new Promise((resolve) => {
    pending.set({
      projectName,
      answer: (choice) => {
        pending.set(null);
        resolve(choice);
      },
    });
  });
}

export const useLeaveQuestion = (): LeaveQuestion | null => useObservable(pending);
