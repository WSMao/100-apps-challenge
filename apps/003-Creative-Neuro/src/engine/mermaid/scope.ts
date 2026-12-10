/**
 * Creative-Neuro Algorithmic Engine - Mermaid Type & Pure Mode Scope Helpers
 * Layer 2 Zero-DOM Pure TypeScript Helpers
 */

import type {
  MermaidDiagramType,
  NeuroNode,
  NeuroNodeType,
  ToolMode,
} from '../../types/index.ts';
import { isMermaidFlowchartInScopeNodeType } from './serializer.ts';

export const MERMAID_TYPE_OPTIONS: ReadonlyArray<{
  value: MermaidDiagramType;
  label: string;
  description: string;
}> = [
  { value: 'flowchart', label: 'Flowchart', description: 'Two-way canvas sync with ELK layout' },
  { value: 'sequence', label: 'Sequence', description: 'Sequence diagram syntax editing and preview' },
  { value: 'state', label: 'State', description: 'State machine syntax editing and preview' },
  { value: 'class', label: 'Class', description: 'Class diagram syntax editing and preview' },
];

export const MERMAID_TYPE_PREVIEWS: Record<MermaidDiagramType, string> = {
  flowchart: [
    'flowchart TB',
    '  A["Start"] --> B{"Decision"}',
    '  B -->|Yes| C["Done"]',
  ].join('\n'),
  sequence: [
    'sequenceDiagram',
    '  participant Client',
    '  participant Server',
    '  Client->>Server: Request',
    '  Server-->>Client: Response',
  ].join('\n'),
  state: [
    'stateDiagram-v2',
    '  [*] --> Idle',
    '  Idle --> Running: start',
    '  Running --> [*]',
  ].join('\n'),
  class: [
    'classDiagram',
    '  class DiagramDocument {',
    '    +MermaidDiagramType mermaidType',
    '    +boolean pureMermaidMode',
    '  }',
  ].join('\n'),
};

const PURE_FLOWCHART_TOOLS = new Set<ToolMode>([
  'select',
  'shape',
  'text',
  'connect',
  'frame',
]);

/**
 * Returns syntax preview snippet for the given Mermaid diagram type.
 */
export function getMermaidTypePreview(type: MermaidDiagramType): string {
  return MERMAID_TYPE_PREVIEWS[type] ?? MERMAID_TYPE_PREVIEWS.flowchart;
}

/**
 * Returns true if the given Toolbar ToolMode is permitted when Pure Mermaid Mode is active
 * for the specified Mermaid diagram type.
 */
export function isToolAllowedInPureMermaidMode(
  tool: ToolMode,
  mermaidType: MermaidDiagramType = 'flowchart'
): boolean {
  if (mermaidType === 'flowchart') {
    return PURE_FLOWCHART_TOOLS.has(tool);
  }
  return tool === 'select';
}

/**
 * Returns true if a Canvas Object node type is supported in Pure Mermaid Mode
 * for the specified Mermaid diagram type.
 */
export function isNodeTypeInMermaidScope(
  nodeType: NeuroNodeType | string | undefined,
  mermaidType: MermaidDiagramType = 'flowchart'
): boolean {
  if (mermaidType === 'flowchart') {
    return isMermaidFlowchartInScopeNodeType(nodeType);
  }
  return false;
}

/**
 * Returns all nodes from `nodes` that fall outside the supported scope of `mermaidType`.
 * Only flowchart defines a node scope today; other types (sequence/state/class) have no
 * supported scope yet, so nothing is reported out of scope (confirming Pure Mode never wipes content).
 */
export function findOutOfScopeDiagramNodes(
  nodes: NeuroNode[],
  mermaidType: MermaidDiagramType = 'flowchart'
): NeuroNode[] {
  if (mermaidType !== 'flowchart') return [];
  return nodes.filter((node) => !isNodeTypeInMermaidScope(node.type, mermaidType));
}
