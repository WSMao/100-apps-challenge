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

type LayoutState = Pick<ProjectStore, 'pages' | 'nodes' | 'edges'>;
type Layout = { nodes: NeuroNode[]; edges: NeuroEdge[] };

/** Where some of a Page's objects go in their own Page Auto Layout; `connectors`: Connectors among them (#281). */
export type PageObjectsLayout = Layout & { connectors: number };

/** Re-lays out a Page (all of its objects) in place on the draft. Locked objects stay put. */
export function relayoutPageInDraft(
  state: ProjectStore,
  pageId: string,
  directionOverride?: DiagramOrientation
): void {
  const page = state.pages[pageId];
  if (!page) return;
  const settings = resolvePageLayoutSettings(page);
  const result = layoutOf(
    state,
    page.nodeIds,
    page.edgeIds,
    directionOverride ? { ...settings, layoutDirection: directionOverride } : settings
  );
  if (!result) return;
  writeLayout(state, result);
  page.updatedAt = Date.now();
}

/**
 * Page Auto Layout of only some of a Page's objects (with everything inside them), as if they were
 * alone on the Page: the Page's settings, except that unconnected ones are always gathered next to
 * the rest. Connectors between them are re-routed; nothing else on the Page changes (#281).
 * Pure: returns where everything would go (`connectors`: Connectors among them), or null if none.
 */
export function pageObjectsLayout(
  state: LayoutState,
  pageId: string,
  ids: readonly string[]
): PageObjectsLayout | null {
  const page = state.pages[pageId];
  if (!page) return null;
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
  const result = layoutOf(state, nodeIds, edgeIds, { ...resolvePageLayoutSettings(page), floatingLayout: 'gather' });
  return result && { ...result, connectors: edgeIds.length };
}

/** Writes a layout (`pageObjectsLayout`) of the Page `pageId` in place on the draft. */
export function writePageObjectsLayoutInDraft(state: ProjectStore, pageId: string, layout: PageObjectsLayout): void {
  writeLayout(state, layout);
  state.pages[pageId].updatedAt = Date.now();
}

function layoutOf(
  state: LayoutState,
  nodeIds: readonly string[],
  edgeIds: readonly string[],
  settings: PageLayoutSettings
): Layout | null {
  const nodes = nodeIds
    .map((id) => state.nodes[id])
    .filter((n): n is NeuroNode => Boolean(n))
    .map(plain);
  if (nodes.length === 0) return null;
  const edges = edgeIds
    .map((id) => state.edges[id])
    .filter((e): e is NeuroEdge => Boolean(e))
    .map(plain);
  return applyPageAutoLayout(nodes, edges, settings);
}

function writeLayout(state: ProjectStore, result: Layout): void {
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
