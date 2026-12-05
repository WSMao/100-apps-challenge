/**
 * Ticket #89 round 3, item 3: while dragging a Connector out of an inner object's `+` handle, the
 * Diagram shows the same live preview as the Page: a path that follows the Connector type that
 * will be created (Step / Line / Curve), leaving from the dragged side, snapping to the nearest
 * side of an object under the cursor. The path comes from the SAME routing the final Connector uses.
 */
import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { NeuroNode } from '../src/types/index.ts';
import { buildMindMapEdgePath, computeConnectPreview } from '../src/engine/index.ts';
import { ConnectPreviewPath } from '../src/components/diagram/diagramInnerViews.tsx';

const mk = (id: string, x: number, y: number, w = 160, h = 60): NeuroNode =>
  ({ id, type: 'shape', position: { x, y }, width: w, height: h, data: { label: id } }) as NeuroNode;

const A = mk('a', 100, 100);
const B = mk('b', 500, 300);
const nodes = [A, B];

describe('Connect-time live preview in a Diagram (#89 item 3)', () => {
  it('follows the Connector type: Line is one segment, Curve uses bezier, Step is orthogonal', () => {
    const cursor = { x: 420, y: 260 };
    const straight = computeConnectPreview({ source: A, direction: 'right', cursor, routingType: 'straight', nodes });
    const curve = computeConnectPreview({ source: A, direction: 'right', cursor, routingType: 'bezier', nodes });
    const step = computeConnectPreview({ source: A, direction: 'right', cursor, routingType: 'smoothstep', nodes });
    expect(straight.pathD).toMatch(/^M [\d.-]+ [\d.-]+ L [\d.-]+ [\d.-]+$/);
    expect(curve.pathD).toContain(' C ');
    expect(step.pathD).not.toBe(straight.pathD);
    expect(step.pathD).not.toBe(curve.pathD);
  });

  it('leaves from the dragged side of the source object and ends at the cursor', () => {
    const p = computeConnectPreview({
      source: A,
      direction: 'right',
      cursor: { x: 420, y: 260 },
      routingType: 'straight',
      nodes,
    });
    expect(p.from).toEqual({ x: 260, y: 130 });
    expect(p.targetId).toBeNull();
    expect(p.pathD.startsWith('M 260 130')).toBe(true);
    expect(p.pathD.endsWith('L 420 260')).toBe(true);
  });

  it('over another object it snaps to that object nearest side, exactly like the final Connector', () => {
    const cursor = { x: 505, y: 330 }; // near the left edge of B
    const p = computeConnectPreview({
      source: A,
      direction: 'right',
      cursor,
      routingType: 'smoothstep',
      nodes,
      target: B,
    });
    expect(p.targetId).toBe('b');
    expect(p.targetHandle).toBe('left');
    const finalConnector = buildMindMapEdgePath(
      A,
      B,
      'smoothstep',
      { isBranch: false, sourceHandle: 'right', targetHandle: 'left', strokeWidth: 2 },
      nodes
    );
    expect(p.pathD).toBe(finalConnector.pathD);
  });

  it('renders as a dashed SVG path tagged with its routing type and snapped target', () => {
    const p = computeConnectPreview({
      source: A,
      direction: 'bottom',
      cursor: { x: 300, y: 400 },
      routingType: 'bezier',
      nodes,
    });
    const html = renderToStaticMarkup(
      React.createElement('svg', null, React.createElement(ConnectPreviewPath, { preview: p, routingType: 'bezier' }))
    );
    expect(html).toContain('data-testid="diagram-connect-preview"');
    expect(html).toContain('data-routing="bezier"');
    expect(html).toContain('stroke-dasharray');
    expect(html).toContain(`d="${p.pathD}"`);
  });
});
