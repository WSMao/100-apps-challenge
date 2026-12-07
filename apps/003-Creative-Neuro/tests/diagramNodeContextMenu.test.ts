/**
 * Ticket #97 follow-up: the Page's node context menu is available on Diagram inner nodes
 * (same component, scoped by `diagramPath`), including "Delete with Content" for a Frame.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { vi } from 'vitest';

vi.mock('react/jsx-dev-runtime', async (importOriginal) =>
  (await import('./helpers/gestureHarness.ts')).wrapJsxDevRuntime(await importOriginal<any>())
);
vi.mock('react/jsx-runtime', async (importOriginal) =>
  (await import('./helpers/gestureHarness.ts')).wrapJsxRuntime(await importOriginal<any>())
);

import React from 'react';
import { createStandaloneDiagramPayload } from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { ContextMenu } from '../src/components/canvas/ContextMenu.tsx';
import { recorded, render } from './helpers/gestureHarness.ts';
import type { NeuroNode } from '../src/types/index.ts';

const store = () => useProjectStore.getState();
const docNodes = (d: string): NeuroNode[] => store().nodes[d].data.diagram!.nodes;

beforeEach(() => {
  store().resetToSeed();
  recorded.clear();
});

function seed() {
  const diagramId = store().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
  const frameId = store().addDiagramInnerNode(diagramId, {
    type: 'frame', position: { x: 100, y: 100 }, width: 400, height: 300,
  }) as string;
  const childId = store().addDiagramInnerNode(diagramId, {
    type: 'shape', position: { x: 150, y: 150 }, width: 100, height: 60,
  }) as string;
  return { diagramId, frameId, childId };
}

function open(diagramId: string, nodeId: string) {
  // renderToStaticMarkup reads the server snapshot (initial state): read the live client snapshot
  vi.spyOn(React, 'useSyncExternalStore').mockImplementation(((_sub: unknown, getSnapshot: () => unknown) =>
    getSnapshot()) as never);
  render(
    React.createElement(ContextMenu, {
      x: 10, y: 10, flowX: 0, flowY: 0,
      targetNodeId: nodeId,
      diagramPath: [diagramId],
      onClose: () => {},
    })
  );
}

describe('Diagram inner-node context menu', () => {
  it('a Frame offers Delete with Content, which removes the Frame and its descendants', () => {
    const { diagramId, frameId, childId } = seed();
    expect(docNodes(diagramId).find((n) => n.id === childId)!.parentId).toBe(frameId);
    open(diagramId, frameId);
    const item = recorded.get('context-delete-frame-with-content');
    expect(item, 'Delete with Content must be offered for a Frame').toBeTruthy();
    item!.props.onClick();
    expect(docNodes(diagramId).map((n) => n.id)).toEqual([]);
  });

  it('plain Delete on a Frame keeps its children (released to the root)', () => {
    const { diagramId, frameId, childId } = seed();
    open(diagramId, frameId);
    recorded.get('context-delete-node')!.props.onClick();
    const left = docNodes(diagramId);
    expect(left.map((n) => n.id)).toEqual([childId]);
    expect(left[0].parentId).toBeUndefined();
  });

  it('a non-Frame node does not offer Delete with Content', () => {
    const { diagramId, childId } = seed();
    open(diagramId, childId);
    expect(recorded.get('context-delete-frame-with-content')).toBeUndefined();
    expect(recorded.get('context-delete-node')).toBeTruthy();
  });
});
