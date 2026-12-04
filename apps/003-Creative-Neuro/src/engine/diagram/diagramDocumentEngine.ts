/**
 * Creative-Neuro Diagram Document Engine
 * Path: src/engine/diagram/diagramDocumentEngine.ts
 *
 * Pure functions for creating and managing isolated DiagramDocument containers
 * and their independent viewport math.
 */

import type {
  DiagramDocument,
  DiagramViewport,
  NeuroNode,
  Point,
} from '../../types/index.ts';
import {
  computeMindMapViewportForFit,
  computeMindMapWheelViewport,
  type MindMapWheelEventInput,
} from '../mindmap/mindmapDocumentEngine.ts';

export type DiagramWheelEventInput = MindMapWheelEventInput;

export function createDefaultDiagramDocument(
  options: Partial<DiagramDocument> = {}
): DiagramDocument {
  return {
    nodes: options.nodes ? [...options.nodes] : [],
    edges: options.edges ? [...options.edges] : [],
    viewport: options.viewport ? { ...options.viewport } : { x: 0, y: 0, zoom: 1 },
    mode: options.mode ?? 'editing',
    diagramOrientation: options.diagramOrientation ?? 'TB',
    continuousLayout: options.continuousLayout ?? false,
    lineJumpsEnabled: options.lineJumpsEnabled ?? false,
    connectorRouting: options.connectorRouting ?? 'smoothstep',
    layoutSpacing: options.layoutSpacing ?? 'normal',
    mermaidPanelOpen: options.mermaidPanelOpen ?? false,
    pureMermaidMode: options.pureMermaidMode ?? false,
    mermaidType: options.mermaidType ?? 'flowchart',
    mermaidCode: options.mermaidCode ?? 'flowchart TB\n',
  };
}

export function createStandaloneDiagramPayload(
  position: Point,
  _isDark = false,
  options: Partial<DiagramDocument> = {}
) {
  const doc = createDefaultDiagramDocument(options);
  return {
    type: 'diagram' as const,
    position,
    width: 520,
    height: 340,
    locked: false,
    data: {
      label: 'Untitled Diagram',
      title: 'Untitled Diagram',
      locked: false,
      backgroundColor: 'transparent',
      borderColor: 'transparent',
      diagramMode: 'embedded' as const,
      diagramKind: 'flowchart' as const,
      diagramOrientation: doc.diagramOrientation,
      continuousLayout: doc.continuousLayout,
      mermaidCode: doc.mermaidCode,
      diagram: doc,
    },
  };
}

export function computeDiagramViewportForFit(
  nodes: NeuroNode[],
  frameWidth: number,
  frameHeight: number,
  padding = 24
): DiagramViewport {
  return computeMindMapViewportForFit(nodes, frameWidth, frameHeight, padding);
}

export function computeDiagramWheelViewport(
  viewport: DiagramViewport,
  input: DiagramWheelEventInput
): DiagramViewport {
  return computeMindMapWheelViewport(viewport, input);
}
