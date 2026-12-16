/**
 * A read-only drawing of a converted MindMap (#307, spec #253): the right side of the preview dialog for a MindMap result.
 * Path: src/components/imageToGraphic/MindMapPreview.tsx
 *
 * Plain SVG from the document: each topic's box and text in its theme colors, each branch as a curve between the boxes.
 * It takes no clicks and touches no store. #310 replaces it with an editable one (as it does DiagramPreview).
 */
import React from 'react';
import type { MindMapDocument } from '../../types/index.ts';

const MARGIN = 24;

export const MindMapPreview: React.FC<{ document: MindMapDocument; testId?: string }> = ({ document: doc, testId }) => {
  const nodes = doc.nodes.filter((n) => !n.hidden);
  const box = (id: string) => {
    const n = nodes.find((x) => x.id === id);
    return n && { x: n.position.x, y: n.position.y, w: n.width ?? 156, h: n.height ?? 48 };
  };
  const minX = Math.min(0, ...nodes.map((n) => n.position.x));
  const minY = Math.min(0, ...nodes.map((n) => n.position.y));
  const maxX = Math.max(1, ...nodes.map((n) => n.position.x + (n.width ?? 156)));
  const maxY = Math.max(1, ...nodes.map((n) => n.position.y + (n.height ?? 48)));
  const edges = doc.edges.flatMap((e) => {
    const a = box(e.source);
    const b = box(e.target);
    if (!a || !b) return [];
    const horizontal = Math.abs(b.x + b.w / 2 - (a.x + a.w / 2)) >= Math.abs(b.y + b.h / 2 - (a.y + a.h / 2));
    const toRight = b.x >= a.x;
    const toDown = b.y >= a.y;
    const from = horizontal ? { x: toRight ? a.x + a.w : a.x, y: a.y + a.h / 2 } : { x: a.x + a.w / 2, y: toDown ? a.y + a.h : a.y };
    const to = horizontal ? { x: toRight ? b.x : b.x + b.w, y: b.y + b.h / 2 } : { x: b.x + b.w / 2, y: toDown ? b.y : b.y + b.h };
    const mid = horizontal ? { x: (from.x + to.x) / 2, y: 0 } : { x: 0, y: (from.y + to.y) / 2 };
    const d = horizontal
      ? `M${from.x},${from.y} C${mid.x},${from.y} ${mid.x},${to.y} ${to.x},${to.y}`
      : `M${from.x},${from.y} C${from.x},${mid.y} ${to.x},${mid.y} ${to.x},${to.y}`;
    return [{ id: e.id, d }];
  });
  return (
    <svg
      viewBox={`${minX - MARGIN} ${minY - MARGIN} ${maxX - minX + MARGIN * 2} ${maxY - minY + MARGIN * 2}`}
      className="h-full w-full select-none pointer-events-none"
      role="img"
      data-testid={testId}
      data-node-count={nodes.length}
      data-edge-count={edges.length}
    >
      {edges.map((e) => (
        <path key={e.id} d={e.d} fill="none" stroke="#94a3b8" strokeWidth={1.5} />
      ))}
      {nodes.map((n) => {
        const w = n.width ?? 156;
        const h = n.height ?? 48;
        return (
          <g key={n.id} data-testid={testId ? `${testId}-node` : undefined}>
            <rect x={n.position.x} y={n.position.y} width={w} height={h} rx={n.data.shapeType === 'pill' ? h / 2 : 10} fill={n.data.backgroundColor ?? '#ffffff'} stroke={n.data.borderColor ?? '#94a3b8'} strokeWidth={1.5} />
            <text x={n.position.x + w / 2} y={n.position.y + h / 2} fontSize={n.data.fontSize ?? 13} textAnchor="middle" dominantBaseline="middle" fill={n.data.color ?? '#0f172a'}>
              {n.data.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
};
