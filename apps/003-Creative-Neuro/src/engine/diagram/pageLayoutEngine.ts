/**
 * Creative-Neuro Algorithmic Subsystem - Page Auto Layout (#115)
 * Path: src/engine/diagram/pageLayoutEngine.ts
 *
 * A Page carries the same layout settings as a `DiagramDocument` (direction, Continuous, Floating,
 * Connector routing, Spacing, Line Jump). The Page layout reuses the Diagram's ELK pipeline
 * (`applyDiagramElkLayout`) so both containers behave identically; this module only adapts the Page's
 * optional, possibly legacy / hand-edited fields into a safe settings object and runs the layout.
 */

import type {
  DiagramFloatingLayout,
  DiagramOrientation,
  EdgeRoutingType,
  ElkSpacingPreset,
  NeuroEdge,
  NeuroNode,
  Page,
} from '../../types/index.ts';
import { applyDiagramElkLayout, createDefaultDiagramDocument } from './diagramDocumentEngine.ts';

export interface PageLayoutSettings {
  layoutDirection: DiagramOrientation;
  continuousLayout: boolean;
  floatingLayout: DiagramFloatingLayout;
  connectorRouting: EdgeRoutingType;
  layoutSpacing: ElkSpacingPreset;
  lineJump: boolean;
}

const DIRECTIONS: readonly DiagramOrientation[] = ['TB', 'LR', 'BT', 'RL'];
const ROUTINGS: readonly EdgeRoutingType[] = ['smoothstep', 'bezier', 'straight'];
const SPACINGS: readonly ElkSpacingPreset[] = ['compact', 'normal', 'spacious'];

/** The defaults a Page without any layout field (legacy data) resolves to; equal to a new Diagram's. */
export const DEFAULT_PAGE_LAYOUT_SETTINGS: PageLayoutSettings = {
  layoutDirection: 'TB',
  continuousLayout: false,
  floatingLayout: 'leave',
  connectorRouting: 'smoothstep',
  layoutSpacing: 'normal',
  lineJump: true,
};

/** Reads a Page's layout settings, falling back to defaults for missing or invalid values. */
export function resolvePageLayoutSettings(
  page: Partial<Pick<Page, keyof PageLayoutSettings>> | undefined | null
): PageLayoutSettings {
  const d = DEFAULT_PAGE_LAYOUT_SETTINGS;
  const p = page ?? {};
  return {
    layoutDirection: DIRECTIONS.includes(p.layoutDirection as DiagramOrientation)
      ? (p.layoutDirection as DiagramOrientation)
      : d.layoutDirection,
    continuousLayout: p.continuousLayout === true,
    floatingLayout: p.floatingLayout === 'gather' ? 'gather' : d.floatingLayout,
    connectorRouting: ROUTINGS.includes(p.connectorRouting as EdgeRoutingType)
      ? (p.connectorRouting as EdgeRoutingType)
      : d.connectorRouting,
    layoutSpacing: SPACINGS.includes(p.layoutSpacing as ElkSpacingPreset)
      ? (p.layoutSpacing as ElkSpacingPreset)
      : d.layoutSpacing,
    lineJump: typeof p.lineJump === 'boolean' ? p.lineJump : d.lineJump,
  };
}

/**
 * Runs the Page Auto Layout over a Page's nodes and edges (locked objects are fixed obstacles; Floating
 * objects follow `floatingLayout`; edges are re-routed with the Page's routing and Line Jump).
 * Pure: returns new arrays, never mutates its input.
 */
export function applyPageAutoLayout(
  nodes: NeuroNode[],
  edges: NeuroEdge[],
  settings: PageLayoutSettings
): { nodes: NeuroNode[]; edges: NeuroEdge[] } {
  const doc = applyDiagramElkLayout(
    createDefaultDiagramDocument({
      nodes,
      edges,
      diagramOrientation: settings.layoutDirection,
      floatingLayout: settings.floatingLayout,
      connectorRouting: settings.connectorRouting,
      layoutSpacing: settings.layoutSpacing,
      lineJumpsEnabled: settings.lineJump,
    })
  );
  return { nodes: doc.nodes, edges: doc.edges };
}
