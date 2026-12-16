/**
 * AI chat - a step the AI adds to an existing Diagram goes next to the step it is linked to (#282, spec #251)
 * Path: src/ai/chat/diagramStepPlacement.ts
 *
 * A Diagram that was on the Page before the response is never re-laid out by the app (that would
 * undo the user's own arrangement). So when the AI adds a step there without giving x / y, the app
 * places it the way spawning a linked node by hand does: next to the step a new Connector links it
 * to, the next free spot along the Diagram's flow direction (the step it follows → after it; the step
 * it leads to → before it), or beside that step when that spot is taken, never overlapping other
 * objects. Nothing else moves. The AI does not compute coordinates.
 *
 * Skipped for Diagrams created in this response (#279 lays those out), Diagrams with Continuous
 * Auto Layout (the store already laid them out), and Diagrams the batch laid out itself.
 */
import type { CanvasToolCall, CanvasToolStore, RanCanvasToolCall } from '../../canvasTools/index.ts';
import type { DiagramDocument, DiagramOrientation, NeuroNode, Point } from '../../types/index.ts';
import { withAbsolutePositions } from '../../engine/diagram/diagramDocumentEngine.ts';
import { checkAABBCollision } from '../../engine/placement/collision.ts';
import { findCollisionFreePosition, type PlacementDirection } from '../../engine/placement/smartPlacement.ts';

/** Gaps between a node and the next spot, the same as a node spawned by hand. */
const FLOW_GAP = { vertical: 40, horizontal: 80 };
const MARGIN = 24;

const FLOW: Record<DiagramOrientation, PlacementDirection> = { TB: 'bottom', TD: 'bottom', BT: 'top', LR: 'right', RL: 'left' };
const REVERSE: Record<PlacementDirection, PlacementDirection> = { bottom: 'top', top: 'bottom', right: 'left', left: 'right' };
const BESIDE: Record<PlacementDirection, PlacementDirection> = { bottom: 'right', top: 'right', right: 'bottom', left: 'bottom' };

/** A `followUp` for `executeCanvasToolCalls`, shared by every batch of one response. */
export function createDiagramStepPlacement(store: CanvasToolStore): (ran: readonly RanCanvasToolCall[]) => CanvasToolCall[] {
  const createdDiagrams = new Set<string>();
  return (ran) => {
    for (const call of ran) {
      const id = call.name === 'create_diagram' ? (call.result as { id?: unknown } | undefined)?.id : undefined;
      if (typeof id === 'string') createdDiagrams.add(id);
    }
    const laidOut = new Set(ran.filter((c) => c.name === 'auto_layout_diagram').map((c) => c.args.diagramId));

    // New steps without a position, per Diagram, in the order they were created.
    const unplaced = new Map<string, string[]>();
    for (const call of ran) {
      const diagramId = call.args.diagramId;
      const id = (call.result as { id?: unknown } | undefined)?.id;
      if (call.name !== 'create_diagram_node' || typeof diagramId !== 'string' || typeof id !== 'string') continue;
      if (call.args.x !== undefined || call.args.y !== undefined) continue;
      if (createdDiagrams.has(diagramId) || laidOut.has(diagramId)) continue;
      unplaced.set(diagramId, [...(unplaced.get(diagramId) ?? []), id]);
    }

    const calls: CanvasToolCall[] = [];
    for (const [diagramId, ids] of unplaced) {
      const doc = store.getState().nodes[diagramId]?.data.diagram as DiagramDocument | undefined;
      if (!doc || doc.continuousLayout) continue;
      for (const [id, position] of placeSteps(doc, ids)) {
        calls.push({ name: 'update_diagram_node', args: { diagramId, id, x: position.x, y: position.y } });
      }
    }
    return calls;
  };
}

/** Positions (Diagram coordinates) for the new steps `ids` that a Connector links to a placed object. */
function placeSteps(doc: DiagramDocument, ids: readonly string[]): Map<string, Point> {
  const flow = FLOW[doc.diagramOrientation] ?? 'bottom';
  const pending = new Set(ids);
  const nodes = new Map(withAbsolutePositions(doc.nodes).map((n) => [n.id, n]));
  const placed = new Map<string, Point>();

  // A step linked only to another new step is placed once that one is.
  for (let progress = true; progress && pending.size > 0; ) {
    progress = false;
    for (const id of [...pending]) {
      const node = nodes.get(id);
      const link = node && neighborOf(doc, id, (other) => nodes.has(other) && !pending.has(other));
      if (!node || !link) continue;
      const neighbor = nodes.get(link.id)!;
      const obstacles = [...nodes.values()].filter((n) => n.id !== id && !pending.has(n.id));
      const position = freeSpotNextTo(neighbor, node, link.after ? flow : REVERSE[flow], obstacles);
      nodes.set(id, { ...node, position });
      placed.set(id, position);
      pending.delete(id);
      progress = true;
    }
  }
  return placed;
}

/** The placed object a Connector links `id` to: preferably the one it follows. */
function neighborOf(doc: DiagramDocument, id: string, isPlaced: (id: string) => boolean) {
  const from = doc.edges.find((e) => e.target === id && isPlaced(e.source));
  if (from) return { id: from.source, after: true };
  const to = doc.edges.find((e) => e.source === id && isPlaced(e.target));
  return to ? { id: to.target, after: false } : null;
}

const sizeOf = (n: NeuroNode) => ({ width: n.width ?? n.measured?.width ?? 160, height: n.height ?? n.measured?.height ?? 60 });

/** The spot right next to `neighbor` in `direction`, or beside the neighbor when that one is taken. */
function freeSpotNextTo(neighbor: NeuroNode, node: NeuroNode, direction: PlacementDirection, obstacles: NeuroNode[]): Point {
  const n = { ...neighbor.position, ...sizeOf(neighbor) };
  const size = sizeOf(node);
  const spot = {
    bottom: { x: n.x, y: n.y + n.height + FLOW_GAP.vertical },
    top: { x: n.x, y: n.y - size.height - FLOW_GAP.vertical },
    right: { x: n.x + n.width + FLOW_GAP.horizontal, y: n.y },
    left: { x: n.x - size.width - FLOW_GAP.horizontal, y: n.y },
  }[direction];
  const blockers = obstacles.filter((o) => o.type !== 'frame');
  const taken = blockers.some((o) => checkAABBCollision({ ...spot, ...size }, { ...o.position, ...sizeOf(o) }, MARGIN));
  if (!taken) return spot;
  return findCollisionFreePosition(neighbor, BESIDE[direction], blockers, {
    margin: MARGIN,
    defaultWidth: size.width,
    defaultHeight: size.height,
  });
}
