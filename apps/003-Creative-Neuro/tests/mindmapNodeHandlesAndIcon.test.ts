import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import MindMapNode from '../src/components/mindmap/MindMapNode.tsx';
import ShapeNode, { quickAddDirectionalNode } from '../src/components/canvas/nodes/ShapeNode.tsx';
import { createStandaloneMindMapPayload } from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';

function resetStore() {
  useProjectStore.getState().resetToSeed();
}

function makeShapeProps(id: string, width: number, height: number) {
  return {
    id,
    type: 'shape',
    data: { label: 'Hello Shape', locked: false },
    selected: false,
    isConnectable: true,
    zIndex: 1,
    positionAbsoluteX: 100,
    positionAbsoluteY: 100,
    dragging: false,
    draggable: true,
    selectable: true,
    deletable: true,
    width,
    height,
  } as any;
}

describe('MindMapNode 4-edge + ConnectorHandles & Header Icon', () => {
  beforeEach(() => {
    resetStore();
  });

  it('MindMapNode renders dual-layer 4-edge "+" ConnectorHandles matching ShapeNode and uses group hover', () => {
    const store = useProjectStore.getState();
    const mmPayload = createStandaloneMindMapPayload({ x: 100, y: 100 }, false);
    const mmId = store.addNode(mmPayload);
    const mmNode = useProjectStore.getState().nodes[mmId];

    const mmHtml = renderToStaticMarkup(
      React.createElement(
        ReactFlowProvider,
        null,
        React.createElement(MindMapNode, {
          id: mmId,
          type: 'mindmap',
          data: mmNode.data,
          selected: false,
          isConnectable: true,
          zIndex: 1,
          positionAbsoluteX: 100,
          positionAbsoluteY: 100,
          dragging: false,
          draggable: true,
          selectable: true,
          deletable: true,
          width: mmNode.width || 520,
          height: mmNode.height || 340,
        } as any)
      )
    );

    const shapeHtml = renderToStaticMarkup(
      React.createElement(
        ReactFlowProvider,
        null,
        React.createElement(ShapeNode, makeShapeProps('shape-1', 160, 60))
      )
    );

    // Must NOT contain legacy 14x14 dot handles (!w-3.5 !h-3.5)
    expect(mmHtml).not.toContain('!w-3.5 !h-3.5 !bg-indigo-500');

    // Outer wrapper must include `group` so ConnectorHandles `group-hover:opacity-100` works
    expect(mmHtml).toMatch(/class="[^"]*\bgroup\b[^"]*group\/mmframe[^"]*"/);

    const directions = ['top', 'right', 'bottom', 'left'] as const;
    for (const dir of directions) {
      expect(mmHtml).toContain(`data-handleid="${dir}"`);
      const sourceRegex = new RegExp(
        `class="[^"]*!w-5 !h-5[^"]*opacity-0 group-hover:opacity-100[^"]*"[^>]*data-handleid="${dir}"|data-handleid="${dir}"[^>]*class="[^"]*!w-5 !h-5[^"]*opacity-0 group-hover:opacity-100[^"]*"`
      );
      expect(mmHtml).toMatch(sourceRegex);
      expect(shapeHtml).toMatch(sourceRegex);
    }

    const mmHandleMatches = mmHtml.match(/react-flow__handle/g) || [];
    const shapeHandleMatches = shapeHtml.match(/react-flow__handle/g) || [];
    expect(mmHandleMatches.length).toBe(shapeHandleMatches.length);
  });

  it('MindMapNode header replaces the legacy indigo dot with RadialMindMapIcon', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 100, y: 100 }, false));
    const mmNode = useProjectStore.getState().nodes[mmId];

    const mmHtml = renderToStaticMarkup(
      React.createElement(
        ReactFlowProvider,
        null,
        React.createElement(MindMapNode, {
          id: mmId,
          type: 'mindmap',
          data: mmNode.data,
          selected: false,
          isConnectable: true,
          zIndex: 1,
          positionAbsoluteX: 100,
          positionAbsoluteY: 100,
          dragging: false,
          draggable: true,
          selectable: true,
          deletable: true,
          width: mmNode.width || 520,
          height: mmNode.height || 340,
        } as any)
      )
    );

    // Legacy dot span must be removed
    expect(mmHtml).not.toContain('w-2 h-2 rounded-full bg-indigo-500');
    // RadialMindMapIcon SVG in indigo accent must be present in the header
    expect(mmHtml).toContain('text-indigo-500 dark:text-indigo-400');
    expect(mmHtml).toMatch(/<svg[^>]*class="[^"]*text-indigo-500 dark:text-indigo-400[^"]*"/);
  });

  it('quickAddDirectionalNode from a MindMapNode spawns a standard 160x60 non-transparent connected Shape node', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 200, y: 200 }, false));

    const result = quickAddDirectionalNode(mmId, 'right');
    expect(result).not.toBeNull();

    const updated = useProjectStore.getState();
    const spawned = updated.nodes[result!.nodeId];
    expect(spawned).toBeDefined();
    expect(spawned.type).toBe('shape');
    expect(spawned.width).toBe(160);
    expect(spawned.height).toBe(60);
    expect(spawned.data?.backgroundColor).not.toBe('transparent');
    expect(spawned.data?.borderColor).not.toBe('transparent');
    expect(updated.selectedNodeIds).toEqual([result!.nodeId]);

    const edge = Object.values(updated.edges).find(
      (e) => e.source === mmId && e.target === result!.nodeId
    );
    expect(edge).toBeDefined();
    expect(edge?.sourceHandle).toBe('right');
    expect(edge?.targetHandle).toBe('left');
  });
});
