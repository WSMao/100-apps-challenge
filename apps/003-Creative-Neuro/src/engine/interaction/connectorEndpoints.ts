/**
 * Creative-Neuro Shared Interaction Layer: Connector endpoint handles vs node hover handles
 * Path: src/engine/interaction/connectorEndpoints.ts
 *
 * While a Connector is selected its two endpoint handles must stay draggable. The nodes it connects
 * therefore show no hover `+` handles (Page and Diagram share this rule), so the `+` / invisible
 * target handles can never sit on top of an endpoint handle.
 */

export interface ConnectorEnds {
  source: string;
  target: string;
}

/** True when `nodeId` is an end node of any currently selected Connector. */
export function isConnectorEndpointNode(
  nodeId: string,
  selectedEdgeIds: ReadonlyArray<string>,
  getEdge: (edgeId: string) => ConnectorEnds | undefined
): boolean {
  for (const edgeId of selectedEdgeIds) {
    const edge = getEdge(edgeId);
    if (edge && (edge.source === nodeId || edge.target === nodeId)) return true;
  }
  return false;
}
