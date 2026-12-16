/**
 * AI chat - a Diagram the AI creates is always laid out (#279, spec #251)
 * Path: src/ai/chat/diagramAutoLayout.ts
 *
 * One response's memory of the Diagrams it created. After every tool batch, each of those Diagrams
 * the batch drew in gets the Diagram's own Auto Layout (with the options saved on the Diagram, so a
 * direction the AI chose with auto_layout_diagram is kept), inside the batch's Undo step. The AI
 * never has to compute coordinates, and nothing depends on it remembering to ask for a layout.
 *
 * Diagrams that existed before the response are never re-laid out here, so a later request to
 * change them keeps the user's own adjustments.
 */
import type { CanvasToolCall, RanCanvasToolCall } from '../../canvasTools/index.ts';

/** A `followUp` for `executeCanvasToolCalls`, shared by every batch of one response. */
export function createDiagramAutoLayout(): (ran: readonly RanCanvasToolCall[]) => CanvasToolCall[] {
  const created = new Set<string>();
  return (ran) => {
    // Diagram id → the name of the last call in this batch that drew in it.
    const lastCall = new Map<string, string>();
    for (const call of ran) {
      if (call.name === 'create_diagram') {
        const id = (call.result as { id?: unknown } | undefined)?.id;
        if (typeof id === 'string') created.add(id);
      }
      const diagramId = call.name === 'create_diagram' ? (call.result as { id?: unknown }).id : call.args.diagramId;
      if (typeof diagramId === 'string' && created.has(diagramId)) lastCall.set(diagramId, call.name);
    }
    return [...lastCall]
      .filter(([, name]) => name !== 'auto_layout_diagram')
      .map(([diagramId]) => ({ name: 'auto_layout_diagram', args: { diagramId } }));
  };
}
