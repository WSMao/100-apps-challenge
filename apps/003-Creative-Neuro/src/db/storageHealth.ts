/**
 * Whether the browser copy (IndexedDB) of the project could be saved (#127).
 * `saveProjectToDb` reports every outcome; the UI shows a notice while a problem stands.
 */

export type SaveProblem = { reason: 'quota' | 'unknown' };

let saveProblem: SaveProblem | null = null;
const listeners = new Set<() => void>();

const classify = (error: unknown): SaveProblem => ({
  reason: error instanceof Error && error.name === 'QuotaExceededError' ? 'quota' : 'unknown',
});

/** Records the outcome of a save: `null` for success, the thrown error for a failure. */
export function reportSaveOutcome(error: unknown | null): void {
  const next = error === null ? null : classify(error);
  if (next?.reason === saveProblem?.reason) return;
  saveProblem = next;
  listeners.forEach((listener) => listener());
}

export const getSaveProblem = (): SaveProblem | null => saveProblem;

export function subscribeSaveProblem(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
