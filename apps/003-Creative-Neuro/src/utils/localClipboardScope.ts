/**
 * Creative-Neuro Local Clipboard Scope (#99)
 * Path: src/utils/localClipboardScope.ts
 *
 * The legacy Diagram Focus modal (a Diagram without a DiagramDocument, or one nested in a MindMap) keeps its
 * objects in component state instead of the store. While it is open it registers this adapter so copy / cut /
 * paste / duplicate can act on that state through the same controller as every other scope.
 */

import type { NeuroEdge, NeuroNode } from '../types/index.ts';

export interface LocalClipboardCanvas {
  nodes: NeuroNode[];
  edges: NeuroEdge[];
  selectedIds: string[];
}

export interface LocalClipboardScope {
  read(): LocalClipboardCanvas;
  /** Adds the pasted objects / Connectors, applies grown existing Frames and selects `selectIds`. */
  insert(plan: {
    nodes: NeuroNode[];
    edges: NeuroEdge[];
    updatedExisting: NeuroNode[];
    selectIds: string[];
  }): void;
  /** Removes the objects (and their incident Connectors). */
  remove(ids: string[]): void;
}

const active: LocalClipboardScope[] = [];

/** Registers the open modal's adapter; the latest registration wins. Returns the unregister function. */
export function registerLocalClipboardScope(scope: LocalClipboardScope): () => void {
  active.push(scope);
  return () => {
    const i = active.indexOf(scope);
    if (i >= 0) active.splice(i, 1);
  };
}

export function getLocalClipboardScope(): LocalClipboardScope | null {
  return active[active.length - 1] ?? null;
}
