/**
 * AI chat - "Undo this response" (spec #249, #270)
 * Path: src/ai/chat/responseUndo.ts
 *
 * A response's tool batches each pushed one Undo entry (`historyEntry` on its `toolBatch` event).
 * The response can be undone in one go only while those entries are, in order, the newest entries
 * of the Undo history: any later change (the user's, another response's, ⌘Z, or opening another
 * project, which clears the history) breaks that, so the user's own later work is never undone.
 * Undoing calls the store's own `undo()` once per batch, so ⌘Z / ⌘⇧Z keep working per batch.
 */
import type { CanvasToolStore } from '../../canvasTools/index.ts';
import type { ChatEvent, UndoHistoryEntry } from './types.ts';

/**
 * - `none`: the response changed nothing.
 * - `running`: a response is still running; wait for it.
 * - `available`: its batches are the newest history; one click undoes them all.
 * - `superseded`: something changed after it (or the history was cleared); disabled.
 * - `undone`: already undone from the chat.
 */
export type ResponseUndoState = 'none' | 'running' | 'available' | 'superseded' | 'undone';

type ToolBatchEvent = Extract<ChatEvent, { type: 'toolBatch' }>;

/** The Undo entries a response pushed, oldest first. */
export function responseHistoryEntries(batches: readonly ToolBatchEvent[]): UndoHistoryEntry[] {
  return batches.flatMap((batch) => (batch.historyEntry ? [batch.historyEntry] : []));
}

/** True when `entries` are exactly the newest Undo entries, in order. */
export function isNewestHistory(store: CanvasToolStore, entries: readonly UndoHistoryEntry[]): boolean {
  if (entries.length === 0) return false;
  const past = store.temporal.getState().pastStates;
  const tail = past.slice(-entries.length);
  return tail.length === entries.length && tail.every((entry, index) => entry === entries[index]);
}

/** Undoes `entries` (one store `undo()` each) if they are the newest history; false otherwise. */
export function undoHistoryEntries(store: CanvasToolStore, entries: readonly UndoHistoryEntry[]): boolean {
  if (!isNewestHistory(store, entries) || store.getState().isDragging) return false;
  for (let i = 0; i < entries.length; i++) {
    const before = store.temporal.getState().pastStates.length;
    store.getState().undo();
    if (store.temporal.getState().pastStates.length >= before) return false; // e.g. a drag is in progress
  }
  return true;
}
