/**
 * AI chat - what one response created (spec #251)
 * Path: src/ai/chat/createdInResponse.ts
 *
 * The app treats objects the AI created in the current response differently from those that were
 * already there (it lays them out; it never re-lays out the user's own). `CreatedDiagrams` is one
 * response's memory of the Diagrams it created, fed with every batch's calls.
 */
import type { RanCanvasToolCall } from '../../canvasTools/index.ts';

/** The id a create call returned, if any. */
export function createdId(call: RanCanvasToolCall): string | undefined {
  const id = (call.result as { id?: unknown } | undefined)?.id;
  return typeof id === 'string' ? id : undefined;
}

/** The Diagrams one response created. */
export class CreatedDiagrams {
  private readonly ids = new Set<string>();

  /** Remembers the Diagrams `ran` (one batch's calls) created. */
  record(ran: readonly RanCanvasToolCall[]): void {
    for (const call of ran) {
      const id = call.name === 'create_diagram' ? createdId(call) : undefined;
      if (id) this.ids.add(id);
    }
  }

  has(diagramId: unknown): boolean {
    return typeof diagramId === 'string' && this.ids.has(diagramId);
  }
}
