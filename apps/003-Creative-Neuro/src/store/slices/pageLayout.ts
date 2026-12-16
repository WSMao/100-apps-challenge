/**
 * Creative-Neuro Store Subsystem - Page Auto Layout transaction helpers (#115)
 * Path: src/store/slices/pageLayout.ts
 *
 * These helpers run INSIDE an existing store `set` (on the immer draft), so the layout lands in the same
 * transaction - and therefore the same Undo step - as the edit that triggered it.
 */

import { current, isDraft } from 'immer';
import type { DiagramOrientation, EdgeRoutingType, NeuroEdge, NeuroNode } from '../../types/index.ts';
import {
  applyPageAutoLayout,
  resolvePageLayoutSettings,
  type PageLayoutSettings,
} from '../../engine/diagram/pageLayoutEngine.ts';
import type { ProjectStore } from './types.ts';

const plain = <T>(v: T): T => (isDraft(v) ? (current(v) as T) : v);

/** Re-lays out a Page (all of its objects) in place on the draft. Locked objects stay put. */
export function relayoutPageInDraft(
  state: ProjectStore,
  pageId: string,
  directionOverride?: DiagramOrientation
): void {
  const page = state.pages[pageId];
  if (!page) return;
  const settings = resolvePageLayoutSettings(page);
  relayoutInDraft(
    state,
    page.nodeIds,
    page.edgeIds,
    directionOverride ? { ...settings, layoutDirection: directionOverride } : settings
  );
  page.updatedAt = Date.now();
}

/**
 * Page Auto Layout of only some of a Page's objects (with everything inside them), as if they were
 * alone on the Page: the Page's settings, except that unconnected ones are always gathered next to
 * the rest. Connectors between them are re-routed; nothing else on the Page changes (#281).
 */
export function relayoutPageObjectsInDraft(state: ProjectStore, pageId: string, ids: readonly string[]): void {
  const page = state.pages[pageId];
  if (!page) return;
  const roots = new Set(ids.filter((id) => page.nodeIds.includes(id)));
  const inBlock = (id: string): boolean => {
    for (let current: string | undefined = id; current; current = state.nodes[current]?.parentId) {
      if (roots.has(current)) return true;
    }
    return false;
  };
  const nodeIds = page.nodeIds.filter(inBlock);
  const edgeIds = page.edgeIds.filter((id) => {
    const edge = state.edges[id];
    return Boolean(edge && inBlock(edge.source) && inBlock(edge.target));
  });
  relayoutInDraft(state, nodeIds, edgeIds, { ...resolvePageLayoutSettings(page), floatingLayout: 'gather' });
  page.updatedAt = Date.now();
}

function relayoutInDraft(
  state: ProjectStore,
  nodeIds: readonly string[],
  edgeIds: readonly string[],
  settings: PageLayoutSettings
): void {
  const nodes = nodeIds
    .map((id) => state.nodes[id])
    .filter((n): n is NeuroNode => Boolean(n))
    .map(plain);
  if (nodes.length === 0) return;
  const edges = edgeIds
    .map((id) => state.edges[id])
    .filter((e): e is NeuroEdge => Boolean(e))
    .map(plain);

  const result = applyPageAutoLayout(nodes, edges, settings);

  for (const laid of result.nodes) {
    const target = state.nodes[laid.id];
    if (!target) continue;
    if (target.position.x !== laid.position.x || target.position.y !== laid.position.y) {
      target.position = { ...laid.position };
    }
    if (laid.width && target.width !== laid.width) target.width = laid.width;
    if (laid.height && target.height !== laid.height) target.height = laid.height;
  }
  for (const laid of result.edges) {
    if (state.edges[laid.id]) state.edges[laid.id] = laid;
  }
}

/** Continuous Auto Layout: relayouts the active Page iff it has Continuous on. Call at the end of an edit's `set`. */
export function relayoutActivePageIfContinuous(state: ProjectStore): void {
  const page = state.pages[state.activePageId];
  if (page?.continuousLayout === true) relayoutPageInDraft(state, state.activePageId);
}

/** New Connectors adopt the active Page's Connector routing once it has one; otherwise the toolbar default. */
export function pageDefaultRouting(state: {
  pages: Record<string, { connectorRouting?: EdgeRoutingType }>;
  activePageId: string;
  defaultEdgeRoutingType?: EdgeRoutingType;
}): EdgeRoutingType {
  return (
    state.pages[state.activePageId]?.connectorRouting ||
    state.defaultEdgeRoutingType ||
    'smoothstep'
  );
}
