/**
 * AI chat panel - clicking an object in a response's change list (#269): go to its Page,
 * select it and pan it into view (the same "ensure visible" the arrow keys use).
 * Path: src/components/aiChat/revealChangedObject.ts
 */
import type { ChangedObject } from '../../ai/chat/index.ts';
import type { CanvasToolStore } from '../../canvasTools/index.ts';

/** Pans the canvas so the object `nodeId` is visible (handled by the Canvas). */
export function ensureNodeVisible(nodeId: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('creative-neuro:ensure-node-visible', { detail: { nodeId } }));
}

/**
 * Selects `object` (a Connector: selects it and shows its start) and brings it into view.
 * Returns false, changing nothing, when it no longer exists.
 */
export function revealChangedObject(
  store: CanvasToolStore,
  object: ChangedObject,
  ensureVisible: (nodeId: string) => void = ensureNodeVisible,
): boolean {
  const state = store.getState();
  const nodeId = object.kind === 'connector' ? state.edges[object.id]?.source : object.id;
  if (!nodeId || !state.nodes[nodeId]) return false;

  const pageId = Object.values(state.pages).find((page) =>
    object.kind === 'connector' ? page.edgeIds.includes(object.id) : page.nodeIds.includes(object.id),
  )?.id;
  if (pageId && pageId !== state.activePageId) state.setActivePage(pageId);

  if (object.kind === 'connector') {
    store.getState().setSelectedNodes([]);
    store.getState().setSelectedEdges([object.id]);
  } else {
    store.getState().setSelectedEdges([]);
    store.getState().setSelectedNodes([object.id]);
  }
  ensureVisible(nodeId);
  return true;
}
