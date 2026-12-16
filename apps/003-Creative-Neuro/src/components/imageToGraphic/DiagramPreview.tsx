/**
 * A read-only drawing of a converted Diagram (#305, spec #253): the right side of the preview dialog.
 * Path: src/components/imageToGraphic/DiagramPreview.tsx
 *
 * Plain SVG from `previewGeometry`; it takes no clicks and touches no store. #310 replaces it with an editable one.
 */
import React from 'react';
import type { DiagramDocument } from '../../types/index.ts';
import { previewGeometry, type PreviewNode } from '../../imageToGraphic/previewGeometry.ts';

function outline(n: PreviewNode): React.ReactNode {
  const common = { fill: n.fill, stroke: n.stroke, strokeWidth: 1.5 };
  const { x, y, w, h } = n;
  switch (n.shape) {
    case 'diamond':
      return <polygon points={`${x + w / 2},${y} ${x + w},${y + h / 2} ${x + w / 2},${y + h} ${x},${y + h / 2}`} {...common} />;
    case 'hexagon': {
      const k = Math.min(20, w / 4);
      return <polygon points={`${x + k},${y} ${x + w - k},${y} ${x + w},${y + h / 2} ${x + w - k},${y + h} ${x + k},${y + h} ${x},${y + h / 2}`} {...common} />;
    }
    case 'circle':
      return <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} {...common} />;
    case 'pill':
    case 'stadium':
      return <rect x={x} y={y} width={w} height={h} rx={h / 2} {...common} />;
    case 'cylinder':
    case 'database':
      return <rect x={x} y={y} width={w} height={h} rx={14} {...common} />;
    case 'rectangle':
    case 'subroutine':
      return <rect x={x} y={y} width={w} height={h} rx={2} {...common} />;
    default:
      return <rect x={x} y={y} width={w} height={h} rx={10} {...common} />;
  }
}

export const DiagramPreview: React.FC<{ document: DiagramDocument; testId?: string }> = ({ document: doc, testId }) => {
  const { viewBox, nodes, edges } = previewGeometry(doc);
  return (
    <svg
      viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
      className="h-full w-full select-none pointer-events-none"
      role="img"
      data-testid={testId}
      data-node-count={nodes.length}
      data-edge-count={edges.length}
    >
      <defs>
        <marker id="convert-preview-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#64748b" />
        </marker>
      </defs>
      {edges.map((e) => (
        <g key={e.id}>
          <line
            x1={e.from.x}
            y1={e.from.y}
            x2={e.to.x}
            y2={e.to.y}
            stroke={e.color}
            strokeWidth={1.5}
            strokeDasharray={e.dashed ? '5 4' : undefined}
            markerEnd={e.arrowEnd ? 'url(#convert-preview-arrow)' : undefined}
            markerStart={e.arrowStart ? 'url(#convert-preview-arrow)' : undefined}
          />
          {e.label && (
            <text x={(e.from.x + e.to.x) / 2} y={(e.from.y + e.to.y) / 2 - 4} fontSize={12} textAnchor="middle" fill="#475569" stroke="#ffffff" strokeWidth={3} paintOrder="stroke">
              {e.label}
            </text>
          )}
        </g>
      ))}
      {nodes.map((n) => (
        <g key={n.id} data-testid={testId ? `${testId}-node` : undefined}>
          {outline(n)}
          <text x={n.x + n.w / 2} y={n.y + n.h / 2} fontSize={14} textAnchor="middle" dominantBaseline="middle" fill={n.textColor}>
            {n.label}
          </text>
        </g>
      ))}
    </svg>
  );
};
