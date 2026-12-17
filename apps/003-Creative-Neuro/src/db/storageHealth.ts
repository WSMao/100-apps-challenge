/**
 * Whether the browser copy (IndexedDB) of the project could be saved (#127).
 * `saveProjectToDb` reports every outcome; the UI shows a notice while a problem stands.
 */

import { observableValue } from '../utils/observableValue.ts';

/** `cloud`: a cloud project could not be saved to the cloud (#320), not a browser storage problem. */
export type SaveProblem = { reason: 'quota' | 'unknown' | 'cloud' };

/** The current problem, null while saving works. Tests reset it with `saveProblem.set(null)`. */
export const saveProblem = observableValue<SaveProblem | null>(null);

const classify = (error: unknown, where: 'browser' | 'cloud'): SaveProblem => ({
  reason: where === 'cloud' ? 'cloud' : error instanceof Error && error.name === 'QuotaExceededError' ? 'quota' : 'unknown',
});

/** Records the outcome of a save: `null` for success, the thrown error for a failure. */
export function reportSaveOutcome(error: unknown | null, where: 'browser' | 'cloud' = 'browser'): void {
  const next = error === null ? null : classify(error, where);
  if (next?.reason === saveProblem.get()?.reason) return;
  saveProblem.set(next);
}
