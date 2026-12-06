/** PR #88 round 5 (#89): a selected Connector's end nodes must not show hover `+` handles. */
import { describe, it, expect } from 'vitest';
import { isConnectorEndpointNode } from '../src/engine/index.ts';

const edges: Record<string, { source: string; target: string }> = {
  e1: { source: 'a', target: 'b' },
  e2: { source: 'c', target: 'd' },
};
const getEdge = (id: string) => edges[id];

describe('isConnectorEndpointNode', () => {
  it('is true for both end nodes of a selected connector', () => {
    expect(isConnectorEndpointNode('a', ['e1'], getEdge)).toBe(true);
    expect(isConnectorEndpointNode('b', ['e1'], getEdge)).toBe(true);
  });

  it('is false for nodes of unselected connectors and unrelated nodes', () => {
    expect(isConnectorEndpointNode('c', ['e1'], getEdge)).toBe(false);
    expect(isConnectorEndpointNode('z', ['e1'], getEdge)).toBe(false);
    expect(isConnectorEndpointNode('a', [], getEdge)).toBe(false);
  });

  it('ignores selected ids that no longer resolve to an edge', () => {
    expect(isConnectorEndpointNode('a', ['gone'], getEdge)).toBe(false);
  });

  it('covers every selected connector in a multi-selection', () => {
    expect(isConnectorEndpointNode('d', ['e1', 'e2'], getEdge)).toBe(true);
  });
});
