/**
 * Creative-Neuro Shared Interaction Layer: Diagram scope adapter
 * Path: src/components/workspace/diagramInteractionScope.ts
 *
 * Binds the container-agnostic interaction resolver (`resolveInteractionKey`) to a Diagram
 * scope (Editing on Page, or Focus). The command executor only ever mutates the Diagram
 * document addressed by `scope.path` -- it cannot create or change a Page object.
 */

import {
  createDiagramInteractionPolicy,
  findDirectionalNeighbor,
  isToolAllowedInPureMermaidMode,
  planChildSpawn,
  planDirectionalSpawn,
  planSiblingSpawn,
  resolveDiagramByPath,
  resolveFocusedDiagramPath,
  resolveInteractionKey,
  withAbsolutePositions,
  type InteractionCommand,
  type InteractionKeyEvent,
  type InteractionScope,
  type SpawnPlan,
} from '../../engine/index.ts';
import type { EdgeRoutingType, ToolMode } from '../../types/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { registerDiagramFocusEnter } from '../diagram/diagramFocusNavigation.ts';

type StoreState = ReturnType<typeof useProjectStore.getState>;

export const DIAGRAM_INTERACTION_POLICY = createDiagramInteractionPolicy(
  (tool, mermaidType) =>
    isToolAllowedInPureMermaidMode(tool as ToolMode, mermaidType as never)
);

let lastDiagramMindMapEnter: { nodeId: string; timestamp: number } | null = null;

/**
 * Which Diagram scope (if any) owns keyboard input right now:
 * 1. an inner selection / inline edit inside a Diagram always wins (even when the outer Diagram is
 *    still Page-selected), 2. otherwise the Diagram open in Focus Mode.
 */
export function resolveActiveDiagramScopePath(state: StoreState): string[] | null {
  const sel = state.activeDiagramSelection;
  const focusedPath = resolveFocusedDiagramPath(state);
  if (
    sel &&
    // In Focus Mode only the focused Diagram (or its nested Diagrams) can own the keyboard
    (!focusedPath || focusedPath.every((seg, i) => sel.diagramPath[i] === seg)) &&
    (sel.nodeIds.length > 0 ||
      sel.edgeIds.length > 0 ||
      sel.editingItemId ||
      sel.editingEdgeId)
  ) {
    if (resolveDiagramByPath(state.nodes, sel.diagramPath)) return sel.diagramPath;
  }
  if (focusedPath) return focusedPath;
  return null;
}

export function buildDiagramScope(state: StoreState, path: string[]): InteractionScope | null {
  const resolved = resolveDiagramByPath(state.nodes, path);
  if (!resolved) return null;
  const sel = state.activeDiagramSelection;
  const belongs = Boolean(sel && sel.diagramPath.join('::') === path.join('::'));
  const doc = resolved.doc;
  return {
    kind: 'diagram',
    path,
    // Frame children store Frame-relative positions; spawn / navigation geometry is absolute
    nodes: withAbsolutePositions(doc.nodes),
    edges: doc.edges,
    selectedNodeIds: belongs && sel ? sel.nodeIds : [],
    selectedEdgeIds: belongs && sel ? sel.edgeIds : [],
    toolMode: state.toolMode,
    editable: doc.mode !== 'reading',
    pureMermaidType: doc.pureMermaidMode ? doc.mermaidType || 'flowchart' : null,
  };
}

function selectOnly(state: StoreState, path: string[], nodeId: string): void {
  state.setActiveDiagramSelection({
    diagramPath: path,
    nodeIds: [nodeId],
    edgeIds: [],
    editingItemId: null,
    editingInitialValue: null,
  });
}

function executeSpawn(state: StoreState, scope: InteractionScope, plan: SpawnPlan): boolean {
  const created = state.addDiagramConnectedNode(scope.path, plan.node, plan.edge);
  if (!created) return true; // blocked (e.g. Pure Mermaid scope): consumed, nothing leaks to Page
  if (plan.nextLastDirection) state.setLastDirection(plan.nextLastDirection);
  return true;
}

/** Child / Sibling spawn for one Diagram inner node (context menu), same plan as Tab / Enter. */
export function spawnDiagramRelativeNode(
  path: string[],
  nodeId: string,
  kind: 'child' | 'sibling'
): boolean {
  const state = useProjectStore.getState();
  const scope = buildDiagramScope(state, path);
  const primary = scope?.nodes.find((n) => n.id === nodeId);
  if (!scope || !primary) return false;
  const ctx = {
    nodes: scope.nodes,
    edges: scope.edges,
    lastDirection: state.lastDirection || 'right',
    defaultRouting: (state.defaultEdgeRoutingType || 'smoothstep') as EdgeRoutingType,
  };
  return executeSpawn(
    state,
    scope,
    kind === 'child' ? planChildSpawn(primary, ctx) : planSiblingSpawn(primary, ctx)
  );
}

export function executeDiagramCommand(
  state: StoreState,
  scope: InteractionScope,
  cmd: InteractionCommand,
  e: InteractionKeyEvent & { preventDefault?: () => void }
): boolean {
  const path = scope.path;
  const spawnCtx = {
    nodes: scope.nodes,
    edges: scope.edges,
    lastDirection: state.lastDirection || 'right',
    defaultRouting: (state.defaultEdgeRoutingType || 'smoothstep') as EdgeRoutingType,
  };
  const primary = scope.nodes.find((n) => n.id === scope.selectedNodeIds[0]);

  switch (cmd.type) {
    case 'consume':
      e.preventDefault?.();
      return true;
    case 'nudge':
      e.preventDefault?.();
      state.nudgeDiagramInnerNodes(path, scope.selectedNodeIds, cmd.dx, cmd.dy);
      return true;
    case 'group':
      e.preventDefault?.();
      state.groupDiagramInnerNodes(path, scope.selectedNodeIds);
      return true;
    case 'ungroup':
      e.preventDefault?.();
      state.ungroupDiagramInnerNodes(path, cmd.targetId);
      return true;
    case 'spawn-directional':
      e.preventDefault?.();
      return primary
        ? executeSpawn(state, scope, planDirectionalSpawn(primary, cmd.direction, spawnCtx))
        : true;
    case 'spawn-child':
      e.preventDefault?.();
      return primary ? executeSpawn(state, scope, planChildSpawn(primary, spawnCtx)) : true;
    case 'spawn-sibling':
      e.preventDefault?.();
      return primary ? executeSpawn(state, scope, planSiblingSpawn(primary, spawnCtx)) : true;
    case 'navigate': {
      e.preventDefault?.();
      const next = primary ? findDirectionalNeighbor(scope.nodes, primary.id, cmd.key) : null;
      if (next) selectOnly(state, path, next);
      return true;
    }
    case 'edit':
      if (cmd.initial !== '') e.preventDefault?.();
      state.setActiveDiagramSelection({
        diagramPath: path,
        nodeIds: scope.selectedNodeIds,
        edgeIds: [],
        editingItemId: cmd.nodeId,
        editingInitialValue: cmd.initial,
      });
      return true;
    case 'enter-focus':
      // Enter x2 on a nested Diagram enters Focus at its path (the scope owns the key either way).
      e.preventDefault?.();
      if (registerDiagramFocusEnter([...path, cmd.nodeId])) {
        state.setFocusedDiagramPath([...path, cmd.nodeId]);
      }
      return true;
    case 'mindmap-enter': {
      e.preventDefault?.();
      const now = Date.now();
      if (
        lastDiagramMindMapEnter &&
        lastDiagramMindMapEnter.nodeId === cmd.nodeId &&
        now - lastDiagramMindMapEnter.timestamp <= 600
      ) {
        lastDiagramMindMapEnter = null;
        state.setFocusedMindMapId(cmd.nodeId, [...path, cmd.nodeId]);
        return true;
      }
      lastDiagramMindMapEnter = { nodeId: cmd.nodeId, timestamp: now };
      return true;
    }
    case 'delete':
      e.preventDefault?.();
      state.deleteDiagramSelection(path, {
        nodeIds: scope.selectedNodeIds,
        edgeIds: scope.selectedEdgeIds,
      });
      return true;
    case 'set-tool':
      e.preventDefault?.();
      state.setToolMode(cmd.tool);
      return true;
    case 'cycle-connector': {
      e.preventDefault?.();
      const cycle: EdgeRoutingType[] = ['smoothstep', 'straight', 'bezier'];
      const labels: Record<EdgeRoutingType, string> = {
        smoothstep: 'Step',
        straight: 'Line',
        bezier: 'Curve',
      };
      const current = state.defaultEdgeRoutingType || 'smoothstep';
      const next = cycle[(cycle.indexOf(current) + 1) % cycle.length];
      state.setDefaultEdgeRoutingType(next);
      state.setToolFeedback({
        message: `Connector: ${labels[next]}`,
        routingType: next,
        timestamp: Date.now(),
      });
      return true;
    }
    default:
      return false;
  }
}

/** Handles a key press for the active Diagram scope. Returns true when the scope consumed it. */
export function handleDiagramScopeKeyDown(
  state: StoreState,
  path: string[],
  e: InteractionKeyEvent & { preventDefault?: () => void }
): boolean {
  const scope = buildDiagramScope(state, path);
  if (!scope) return false;
  const cmd = resolveInteractionKey(scope, DIAGRAM_INTERACTION_POLICY, e);
  if (!cmd) return false;
  return executeDiagramCommand(state, scope, cmd, e);
}
