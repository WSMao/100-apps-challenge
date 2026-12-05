/**
 * Creative-Neuro Shared Interaction Layer (Page + Diagram Editing/Focus)
 * Path: src/engine/interaction/interactionLayer.ts
 *
 * Zero-DOM, container-agnostic keyboard interaction resolver. It is designed as
 * "scope + behavior policy":
 *   - `InteractionScope`  : a snapshot of WHERE the user is interacting (Page, or a Diagram
 *                           path in Editing / Focus) and what is selected there.
 *   - `InteractionPolicy` : WHICH behaviors apply (Page behavior is the reference default).
 *                           A future MindMap scope can plug in its own policy.
 *   - `resolveInteractionKey` turns (scope, policy, key event) into an `InteractionCommand`.
 *                           Executors (Page / Diagram adapters) apply the command to their store.
 *
 * Because resolution is scope-bound, a key pressed with an inner Diagram object selected can
 * only ever produce commands for that Diagram scope -- never a Page object.
 */

import type { NeuroEdge, NeuroNode, ToolMode } from '../../types/index.ts';
import type { PlacementDirection } from '../placement/smartPlacement.ts';

export type InteractionScopeKind = 'page' | 'diagram';
export type ArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

export interface InteractionScope {
  kind: InteractionScopeKind;
  /** `[]` for Page, otherwise the Diagram path (`[diagramId, ...nestedDiagramIds]`). */
  path: string[];
  nodes: NeuroNode[];
  edges: NeuroEdge[];
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
  toolMode: ToolMode;
  /** False when the scope is read-only (Diagram Reading Mode). */
  editable: boolean;
  /** Pure Mermaid Mode restriction for Diagram scopes (the active Mermaid type). */
  pureMermaidType?: string | null;
}

export interface InteractionKeyEvent {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

export type ContainerEnterBehavior = 'enter-focus' | 'mindmap-enter' | null;

export interface InteractionPolicy {
  id: string;
  /** Node types that support inline text editing / type-to-edit. */
  isTextEditable: (node: NeuroNode) => boolean;
  /** Node types where Enter edits the label instead of spawning a sibling. */
  isEnterEdits: (node: NeuroNode) => boolean;
  /** Container objects (Diagram / MindMap) reacting to Enter with a mode switch. */
  containerEnter: (node: NeuroNode) => ContainerEnterBehavior;
  /** Single-key tool shortcuts (V R L T C P F D M I). */
  toolKeys: Record<string, ToolMode>;
  isToolAllowed: (tool: ToolMode, scope: InteractionScope) => boolean;
}

export const DEFAULT_TOOL_KEYS: Record<string, ToolMode> = {
  v: 'select',
  r: 'shape',
  l: 'line',
  t: 'text',
  c: 'connect',
  p: 'draw',
  f: 'frame',
  d: 'diagram',
  m: 'mindmap',
  i: 'image',
};

const NON_TEXT_TYPES = new Set<string>(['diagram', 'mindmap', 'image', 'line']);

/** Page behavior is the reference policy; every scope starts from it. */
export function createInteractionPolicy(
  overrides: Partial<InteractionPolicy> = {}
): InteractionPolicy {
  return {
    id: 'page-default',
    isTextEditable: (n) => !NON_TEXT_TYPES.has(n.type),
    isEnterEdits: (n) => n.type === 'text' || n.type === 'frame',
    containerEnter: (n) =>
      n.type === 'diagram' ? 'enter-focus' : n.type === 'mindmap' ? 'mindmap-enter' : null,
    toolKeys: DEFAULT_TOOL_KEYS,
    isToolAllowed: () => true,
    ...overrides,
  };
}

export const PAGE_INTERACTION_POLICY: InteractionPolicy = createInteractionPolicy();

/**
 * Diagram scope shares the Page defaults. The only scope-specific rule is Pure Mermaid Mode,
 * which limits the tool shortcuts to the active Mermaid type.
 */
export function createDiagramInteractionPolicy(
  isToolAllowedInPureMermaid: (tool: ToolMode, mermaidType: string) => boolean
): InteractionPolicy {
  return createInteractionPolicy({
    id: 'diagram-default',
    isToolAllowed: (tool, scope) =>
      !scope.pureMermaidType || isToolAllowedInPureMermaid(tool, scope.pureMermaidType),
  });
}

export type InteractionCommand =
  | { type: 'nudge'; dx: number; dy: number }
  | { type: 'group' }
  | { type: 'ungroup'; targetId: string }
  | { type: 'spawn-directional'; direction: PlacementDirection }
  | { type: 'navigate'; key: ArrowKey }
  | { type: 'spawn-child' }
  | { type: 'spawn-sibling' }
  | { type: 'edit'; nodeId: string; initial: string | null }
  | { type: 'enter-focus'; nodeId: string }
  | { type: 'mindmap-enter'; nodeId: string }
  | { type: 'delete' }
  | { type: 'set-tool'; tool: ToolMode }
  | { type: 'cycle-connector' }
  /** Key is owned by this scope but intentionally does nothing (e.g. blocked tool). */
  | { type: 'consume' };

const ARROWS: ArrowKey[] = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

export function isArrowKey(key: string): key is ArrowKey {
  return (ARROWS as string[]).includes(key);
}

function nodeById(scope: InteractionScope, id: string): NeuroNode | undefined {
  return scope.nodes.find((n) => n.id === id);
}

export function resolveInteractionKey(
  scope: InteractionScope,
  policy: InteractionPolicy,
  e: InteractionKeyEvent
): InteractionCommand | null {
  if (!scope.editable) return null;
  const isMod = Boolean(e.metaKey || e.ctrlKey);
  const sel = scope.selectedNodeIds;

  // Cmd/Ctrl + G (group / ungroup), Cmd/Ctrl + Arrow (nudge)
  if (isMod && !e.altKey) {
    const lower = e.key.toLowerCase();
    if (lower === 'g') {
      if (e.shiftKey) {
        return sel.length > 0 ? { type: 'ungroup', targetId: sel[0] } : { type: 'consume' };
      }
      if (sel.length > 0) {
        const selected = sel
          .map((id) => nodeById(scope, id))
          .filter((n): n is NeuroNode => Boolean(n));
        const firstGid = selected[0]?.groupId || selected[0]?.data?.groupId;
        const allSame =
          Boolean(firstGid) &&
          selected.every((n) => (n.groupId || n.data?.groupId) === firstGid);
        if (allSame && firstGid) return { type: 'ungroup', targetId: firstGid };
        if (sel.length > 1) return { type: 'group' };
      }
      return { type: 'consume' };
    }
    if (isArrowKey(e.key) && sel.length > 0) {
      const step = e.shiftKey ? 10 : 1;
      return {
        type: 'nudge',
        dx: e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
        dy: e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0,
      };
    }
  }

  // Alt + Arrow -> directional connected spawn
  if (e.altKey && !isMod && isArrowKey(e.key) && sel.length > 0) {
    const direction: PlacementDirection =
      e.key === 'ArrowUp'
        ? 'top'
        : e.key === 'ArrowDown'
        ? 'bottom'
        : e.key === 'ArrowLeft'
        ? 'left'
        : 'right';
    return { type: 'spawn-directional', direction };
  }

  // Plain Arrow -> directional selection jump
  if (!isMod && !e.altKey && !e.shiftKey && isArrowKey(e.key) && sel.length > 0) {
    return { type: 'navigate', key: e.key };
  }

  // Tab -> child node
  if (e.key === 'Tab' && !isMod && !e.altKey && !e.shiftKey && sel.length > 0) {
    if (sel.length === 1 && nodeById(scope, sel[0])?.type === 'mindmap') {
      return null;
    }
    return { type: 'spawn-child' };
  }

  // Enter
  if (e.key === 'Enter' && !isMod && !e.altKey && !e.shiftKey) {
    if (sel.length === 1) {
      const single = nodeById(scope, sel[0]);
      if (single) {
        const container = policy.containerEnter(single);
        if (container === 'enter-focus') return { type: 'enter-focus', nodeId: single.id };
        if (container === 'mindmap-enter') return { type: 'mindmap-enter', nodeId: single.id };
        if (policy.isEnterEdits(single)) {
          return { type: 'edit', nodeId: single.id, initial: null };
        }
      }
      return { type: 'spawn-sibling' };
    }
    if (sel.length > 1) return { type: 'spawn-sibling' };
  }

  // F2 / Shift+Enter -> explicit inline edit
  if ((e.key === 'F2' || (e.key === 'Enter' && e.shiftKey)) && !isMod && !e.altKey) {
    if (sel.length === 1) {
      const target = nodeById(scope, sel[0]);
      if (target && policy.isTextEditable(target)) {
        return { type: 'edit', nodeId: target.id, initial: null };
      }
    }
  }

  // Delete / Backspace
  if ((e.key === 'Delete' || e.key === 'Backspace') && !isMod && !e.altKey) {
    if (sel.length > 0 || scope.selectedEdgeIds.length > 0) return { type: 'delete' };
  }

  // Direct type-to-edit
  if (!isMod && !e.altKey && sel.length === 1) {
    const target = nodeById(scope, sel[0]);
    if (target && policy.isTextEditable(target)) {
      if (e.key === ' ') return { type: 'edit', nodeId: target.id, initial: ' ' };
      const isIme =
        e.key === 'Process' ||
        Boolean(e.isComposing) ||
        e.keyCode === 229 ||
        /[^\x00-\x7F]/.test(e.key);
      if (isIme) return { type: 'edit', nodeId: target.id, initial: '' };
      if (e.key.length === 1) return { type: 'edit', nodeId: target.id, initial: e.key };
    }
  }

  // Single-key tool shortcuts
  if (!isMod && !e.altKey && !e.shiftKey) {
    const tool = policy.toolKeys[e.key.toLowerCase()];
    if (tool) {
      if (!policy.isToolAllowed(tool, scope)) return { type: 'consume' };
      if (tool === 'connect' && scope.toolMode === 'connect') {
        return { type: 'cycle-connector' };
      }
      return { type: 'set-tool', tool };
    }
  }

  return null;
}
