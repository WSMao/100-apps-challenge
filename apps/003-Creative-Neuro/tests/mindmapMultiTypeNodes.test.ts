import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import {
  createStandaloneMindMapPayload,
  resolveMindMapByPath,
  clientPointToMindMapWorld,
} from '../src/engine/index.ts';

describe('Ticket #63: Multi-type MindMap Nodes, Nested MindMap/Diagram & Floating Nodes', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('supports adding Text, Shape, Image, Diagram, Nested MindMap, and Floating Nodes inside MindMap', () => {
    const store = useProjectStore.getState();
    const outerId = store.addNode(createStandaloneMindMapPayload({ x: 100, y: 100 }, false));

    // Text node (transparent bg & border by default)
    const textId = store.addMindMapInnerNode([outerId], {
      type: 'text',
      position: { x: 40, y: 40 },
      label: 'MindMap Note',
    });
    expect(textId).toBeTruthy();

    // Shape node (diamond)
    const shapeId = store.addMindMapInnerNode([outerId], {
      type: 'shape',
      shapeType: 'diamond',
      position: { x: 260, y: 40 },
      label: 'Decision',
    });
    expect(shapeId).toBeTruthy();

    // Image node (external URL or asset)
    const imgId = store.addMindMapInnerNode([outerId], {
      type: 'image',
      position: { x: 260, y: 160 },
      width: 200,
      height: 150,
      label: 'photo.png',
      data: { src: 'https://example.com/photo.png', naturalWidth: 400, naturalHeight: 300 },
    });
    expect(imgId).toBeTruthy();

    // Nested Diagram node
    const diagramId = store.addMindMapInnerNode([outerId], {
      type: 'diagram',
      position: { x: 500, y: 40 },
      label: 'Sub Flow',
    });
    expect(diagramId).toBeTruthy();

    // Nested MindMap node
    const nestedMmId = store.addMindMapInnerNode([outerId], {
      type: 'mindmap',
      position: { x: 500, y: 280 },
      label: 'Nested MindMap',
    });
    expect(nestedMmId).toBeTruthy();

    // Double-click empty space -> Floating Node (independent root)
    const floatingId = store.addMindMapInnerNode([outerId], {
      type: 'shape',
      position: { x: 120, y: 320 },
      label: 'Floating Idea',
      isFloating: true,
      isMindMapRoot: true,
    });
    expect(floatingId).toBeTruthy();

    const doc = useProjectStore.getState().nodes[outerId].data.mindmap!;
    const textNode = doc.nodes.find((n) => n.id === textId)!;
    const shapeNode = doc.nodes.find((n) => n.id === shapeId)!;
    const imgNode = doc.nodes.find((n) => n.id === imgId)!;
    const diagramNode = doc.nodes.find((n) => n.id === diagramId)!;
    const nestedMmNode = doc.nodes.find((n) => n.id === nestedMmId)!;
    const floatingNode = doc.nodes.find((n) => n.id === floatingId)!;

    expect(textNode.type).toBe('text');
    expect(textNode.data.backgroundColor).toBe('transparent');
    expect(textNode.data.borderColor).toBe('transparent');

    expect(shapeNode.type).toBe('shape');
    expect(shapeNode.data.shapeType).toBe('diamond');

    expect(imgNode.type).toBe('image');
    expect(imgNode.data.src).toBe('https://example.com/photo.png');

    expect(diagramNode.type).toBe('diagram');
    expect(diagramNode.data.mermaidCode).toContain('flowchart');

    expect(nestedMmNode.type).toBe('mindmap');
    expect(nestedMmNode.data.mindmap?.mainRootId).toBeTruthy();

    expect(floatingNode.data.isFloating).toBe(true);
    expect(floatingNode.data.isMindMapRoot).toBe(true);
    expect(floatingNode.data.isMainRoot).toBe(false);
  });

  it('connects any inner MindMap nodes using Connector edges distinct from Branch edges', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
    const n1 = store.addMindMapInnerNode([mmId], {
      type: 'shape',
      position: { x: 200, y: 60 },
      label: 'A',
    })!;
    const n2 = store.addMindMapInnerNode([mmId], {
      type: 'text',
      position: { x: 420, y: 120 },
      label: 'Note B',
    })!;

    const connId = store.addMindMapConnector([mmId], {
      source: n1,
      target: n2,
      label: 'relates to',
      routingType: 'bezier',
    });
    expect(connId).toBeTruthy();

    const doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const edge = doc.edges.find((e) => e.id === connId)!;
    expect(edge.data?.edgeKind).toBe('connector');
    expect(edge.data?.routingType).toBe('bezier');
    expect(edge.label).toBe('relates to');
  });

  it('isolates multi-level nested MindMap operations, viewports, and coordinate transforms', () => {
    const store = useProjectStore.getState();
    const outerId = store.addNode(createStandaloneMindMapPayload({ x: 50, y: 50 }, false));
    const nestedId = store.addMindMapInnerNode([outerId], {
      type: 'mindmap',
      position: { x: 300, y: 120 },
      label: 'Child Map',
    })!;

    const deepChildId = store.addMindMapInnerNode([outerId, nestedId], {
      type: 'shape',
      position: { x: 180, y: 90 },
      label: 'Deep Topic',
    })!;

    store.setMindMapViewport([outerId], { x: -40, y: -20, zoom: 1.5 });
    store.setMindMapViewport([outerId, nestedId], { x: 25, y: 15, zoom: 0.8 });

    const resolvedOuter = resolveMindMapByPath(useProjectStore.getState().nodes, [outerId])!;
    const resolvedNested = resolveMindMapByPath(useProjectStore.getState().nodes, [outerId, nestedId])!;

    expect(resolvedOuter.doc.viewport).toEqual({ x: -40, y: -20, zoom: 1.5 });
    expect(resolvedNested.doc.viewport).toEqual({ x: 25, y: 15, zoom: 0.8 });
    expect(resolvedOuter.doc.nodes.some((n) => n.id === deepChildId)).toBe(false);
    expect(resolvedNested.doc.nodes.some((n) => n.id === deepChildId)).toBe(true);

    // Deleting an inner node inside nested MindMap does NOT affect outer MindMap
    store.deleteMindMapSelection([outerId, nestedId], { nodeIds: [deepChildId] });
    const afterNested = resolveMindMapByPath(useProjectStore.getState().nodes, [outerId, nestedId])!;
    expect(afterNested.doc.nodes.some((n) => n.id === deepChildId)).toBe(false);
    expect(
      useProjectStore.getState().nodes[outerId].data.mindmap!.nodes.some((n) => n.id === nestedId)
    ).toBe(true);

    // Coordinate transform from screen point to MindMap world accounts for CSS scaling + viewport pan/zoom
    const worldPt = clientPointToMindMapWorld(
      340,
      250,
      { left: 100, top: 100, width: 520, height: 300 },
      520,
      300,
      { x: 40, y: 30, zoom: 2 }
    );
    expect(worldPt).toEqual({ x: 100, y: 60 });
  });

  it('tracks and updates nested Diagram nodes when focused via focusedNestedDiagramTarget', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 100, y: 100 }, false));
    const diagramId = store.addMindMapInnerNode([mmId], {
      type: 'diagram',
      position: { x: 340, y: 100 },
      label: 'Nested Flow',
    })!;

    store.setFocusedNestedDiagramTarget({ mindmapPath: [mmId], nodeId: diagramId });
    expect(useProjectStore.getState().focusedNestedDiagramTarget).toEqual({
      mindmapPath: [mmId],
      nodeId: diagramId,
    });

    store.updateMindMapInnerNode([mmId], diagramId, {
      data: { mermaidCode: 'flowchart LR\n  A --> B' },
    });

    const updated = resolveMindMapByPath(useProjectStore.getState().nodes, [mmId])!
      .doc.nodes.find((n) => n.id === diagramId)!;
    expect(updated.data.mermaidCode).toBe('flowchart LR\n  A --> B');

    store.setFocusedNestedDiagramTarget(null);
    expect(useProjectStore.getState().focusedNestedDiagramTarget).toBeNull();
  });
});
