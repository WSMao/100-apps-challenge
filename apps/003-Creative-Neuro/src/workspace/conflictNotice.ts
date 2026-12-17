/**
 * The notice shown after unsynced local edits were saved as a Conflict copy (#325, ADR-0010 points 4
 * and 5), with the way to open the copy. Set by the tab controller; shown by `ConflictNotices.tsx`.
 */

import { observableValue } from '../utils/observableValue.ts';
import type { ConflictResolution } from '../cloud/cloudSync.ts';

export const conflictNotice = observableValue<ConflictResolution | null>(null);
export const clearConflictNotice = (): void => conflictNotice.set(null);
