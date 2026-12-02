import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import TextNode from '../src/components/canvas/nodes/TextNode.tsx';
import ShapeNode, { quickAddDirectionalNode } from '../src/components/canvas/nodes/ShapeNode.tsx';
import { useProjectStore } from '../src/store/useProjectStore.ts';

function resetStore() {
  useProjectStore.getState().resetToSeed();
}

function makeNodeProps(id: string, type: 'text' | 'shape', width: number, height: number) {
  return {
    id,
    type,
    data: { label: type === 'text' ? 'Hello Text' : 'Hello Shape', locked: false },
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

describe('Issue #72: Unify TextNode 4-edge + Connector handles', () => {
  beforeEach(() => {
    resetStore();
  });

  it('TextNode renders dual-layer 4-edge handles (4 invisible target + 4 "+" source handles) matching ShapeNode', () => {
    const textHtml = renderToStaticMarkup(
      React.createElement(
        ReactFlowProvider,
        null,
        React.createElement(TextNode, makeNodeProps('text-1', 'text', 160, 40))
      )
    );
    const shapeHtml = renderToStaticMarkup(
      React.createElement(
        ReactFlowProvider,
        null,
        React.createElement(ShapeNode, makeNodeProps('shape-1', 'shape', 160, 60))
      )
    );

    // Must NOT contain legacy 8x8 dot handles
    expect(textHtml).not.toContain('!w-2 !h-2 !bg-indigo-400');

    const directions = ['top', 'right', 'bottom', 'left'] as const;
    for (const dir of directions) {
      // Target handle (24x24 invisible)
      expect(textHtml).toContain(`data-handleid="${dir}"`);
      // Source handle (20x20 '+' button revealed on hover)
      const sourceRegex = new RegExp(
        `class="[^"]*!w-5 !h-5[^"]*opacity-0 group-hover:opacity-100[^"]*"[^>]*data-handleid="${dir}"|data-handleid="${dir}"[^>]*class="[^"]*!w-5 !h-5[^"]*opacity-0 group-hover:opacity-100[^"]*"`
      );
      expect(textHtml).toMatch(sourceRegex);
      expect(shapeHtml).toMatch(sourceRegex);
    }

    // Dual-layer count: 4 target + 4 source = 8 handles, and 4 Plus SVGs inside source handles
    const textHandleMatches = textHtml.match(/react-flow__handle/g) || [];
    const shapeHandleMatches = shapeHtml.match(/react-flow__handle/g) || [];
    expect(textHandleMatches.length).toBe(shapeHandleMatches.length);

    const textTargetMatches = textHtml.match(/react-flow__handle[^"]*target/g) || [];
    const textSourceMatches = textHtml.match(/react-flow__handle[^"]*source/g) || [];
    expect(textTargetMatches.length).toBe(4);
    expect(textSourceMatches.length).toBe(4);
  });

  it('quickAddDirectionalNode from a TextNode spawns a standard 160x60 non-transparent connected Shape node', () => {
    const store = useProjectStore.getState();
    const textId = store.addNode({
      type: 'text',
      position: { x: 200, y: 200 },
      width: 160,
      height: 40,
      data: {
        label: 'Note',
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        locked: false,
      },
    });

    const result = quickAddDirectionalNode(textId, 'right');
    expect(result).not.toBeNull();

    const updated = useProjectStore.getState();
    const spawned = updated.nodes[result!.nodeId];
    expect(spawned).toBeDefined();
    expect(spawned.type).toBe('shape');
    expect(spawned.width).toBe(160);
    expect(spawned.height).toBe(60);
    expect(spawned.data?.backgroundColor).not.toBe('transparent');
    expect(updated.selectedNodeIds).toEqual([result!.nodeId]);

    const edge = Object.values(updated.edges).find(
      (e) => e.source === textId && e.target === result!.nodeId
    );
    expect(edge).toBeDefined();
    expect(edge?.sourceHandle).toBe('right');
    expect(edge?.targetHandle).toBe('left');
  });
});
