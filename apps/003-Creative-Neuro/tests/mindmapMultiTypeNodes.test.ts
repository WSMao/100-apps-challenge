import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import {
  createStandaloneMindMapPayload,
  resolveMindMapByPath,
  clientPointToMindMapWorld,
  createDefaultMindMapDocument,
  addNodeToMindMapDocument,
} from '../src/engine/index.ts';
import {
  MindMapEdgeSvgLayer,
  MindMapInnerImageContent,
} from '../src/components/mindmap/MindMapInnerItems.tsx';
import { resolveMindMapToolbarNodeAction } from '../src/components/mindmap/MindMapViewportCanvas.tsx';
import { CONNECTOR_OPTIONS } from '../src/components/workspace/Toolbar.tsx';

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

  it('adds typed Text, Shape, and empty Image child nodes directly via addMindMapChild while keeping string label compatibility', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 100, y: 100 }, false));
    const rootId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;

    const strChildId = store.addMindMapChild([mmId], rootId, 'Legacy String Child');
    const textChildId = store.addMindMapChild([mmId], rootId, { type: 'text' } as unknown as string);
    const diamondChildId = store.addMindMapChild([mmId], rootId, {
      type: 'shape',
      shapeType: 'diamond',
    } as unknown as string);
    const imgChildId = store.addMindMapChild([mmId], rootId, { type: 'image' } as unknown as string);

    const doc = resolveMindMapByPath(useProjectStore.getState().nodes, [mmId])!.doc;
    const strNode = doc.nodes.find((n) => n.id === strChildId)!;
    const textNode = doc.nodes.find((n) => n.id === textChildId)!;
    const diamondNode = doc.nodes.find((n) => n.id === diamondChildId)!;
    const imgNode = doc.nodes.find((n) => n.id === imgChildId)!;

    expect(strNode.type).toBe('shape');
    expect(strNode.data.label).toBe('Legacy String Child');
    expect(textNode.type).toBe('text');
    expect(diamondNode.type).toBe('shape');
    expect(diamondNode.data.shapeType).toBe('diamond');
    expect(imgNode.type).toBe('image');
    expect(imgNode.data.src).toBeUndefined();
    expect(imgNode.data.assetId).toBeUndefined();

    for (const cid of [strChildId, textChildId, diamondChildId, imgChildId]) {
      expect(
        doc.edges.some((e) => e.source === rootId && e.target === cid && e.data?.edgeKind === 'branch')
      ).toBe(true);
    }
  });

  it('renders Upload & URL options inside empty Image nodes, resolves toolbar auto-child vs canvas placement, and shares 3 Connector types', () => {
    // 1. Empty Image node renders Upload and URL controls in Editing mode (matching Page ImageNode)
    const emptyImgMarkup = renderToStaticMarkup(
      React.createElement(MindMapInnerImageContent as any, {
        node: {
          id: 'img-empty-1',
          type: 'image',
          position: { x: 0, y: 0 },
          width: 220,
          height: 160,
          data: { label: 'Image' },
        },
        isDark: false,
        isReading: false,
        onUpdateImageData: () => {},
      })
    );
    expect(emptyImgMarkup).toContain('Upload');
    expect(emptyImgMarkup).toContain('URL');

    const readingEmptyMarkup = renderToStaticMarkup(
      React.createElement(MindMapInnerImageContent as any, {
        node: {
          id: 'img-empty-2',
          type: 'image',
          position: { x: 0, y: 0 },
          width: 220,
          height: 160,
          data: { label: 'Image' },
        },
        isDark: false,
        isReading: true,
        onUpdateImageData: () => {},
      })
    );
    expect(readingEmptyMarkup).not.toContain('mindmap-image-upload-img-empty-2');

    // 2. Toolbar node action helper: single selected shape/text/image adds child for text/shape/image ONLY (diagram/mindmap stay canvas-placed)
    let doc = createDefaultMindMapDocument({ initialLabel: 'Main' });
    const rootId = doc.mainRootId!;
    const nestedDiag = addNodeToMindMapDocument(doc, {
      type: 'diagram',
      position: { x: 300, y: 200 },
      label: 'Diag',
    });
    doc = nestedDiag.doc;

    expect(resolveMindMapToolbarNodeAction(doc, new Set([rootId]), 'text')).toEqual({
      mode: 'add-child',
      parentId: rootId,
      type: 'text',
    });
    expect(resolveMindMapToolbarNodeAction(doc, new Set([rootId]), 'shape', 'diamond')).toEqual({
      mode: 'add-child',
      parentId: rootId,
      type: 'shape',
      shapeType: 'diamond',
    });
    expect(resolveMindMapToolbarNodeAction(doc, new Set([rootId]), 'image')).toEqual({
      mode: 'add-child',
      parentId: rootId,
      type: 'image',
    });
    expect(resolveMindMapToolbarNodeAction(doc, new Set([rootId]), 'diagram')).toEqual({
      mode: 'arm-tool',
      tool: 'diagram',
    });
    expect(resolveMindMapToolbarNodeAction(doc, new Set([rootId]), 'mindmap')).toEqual({
      mode: 'arm-tool',
      tool: 'mindmap',
    });
    // No node selected -> arm tool for empty-space click placement
    expect(resolveMindMapToolbarNodeAction(doc, new Set(), 'text')).toEqual({
      mode: 'arm-tool',
      tool: 'text',
    });
    expect(resolveMindMapToolbarNodeAction(doc, new Set(), 'image')).toEqual({
      mode: 'arm-tool',
      tool: 'image',
    });

    // 3. Shared CONNECTOR_OPTIONS provides all 3 routing types (smoothstep, bezier, straight)
    expect(CONNECTOR_OPTIONS.map((o) => o.type)).toEqual(['smoothstep', 'bezier', 'straight']);

    // 4. MindMapEdgeSvgLayer honors explicit Connector handles & locks Branch edges to layout direction when |dy| > |dx|
    const svgMarkup = renderToStaticMarkup(
      React.createElement(MindMapEdgeSvgLayer as any, {
        nodes: [
          {
            id: 'n_src',
            type: 'shape',
            position: { x: 0, y: 400 },
            width: 156,
            height: 48,
            data: { label: 'Main', mindMapLayout: 'left-to-right' },
          },
          {
            id: 'n_tgt',
            type: 'image',
            position: { x: 212, y: 0 },
            width: 220,
            height: 160,
            data: { label: 'Img' },
          },
        ],
        edges: [
          {
            id: 'e_branch',
            source: 'n_src',
            target: 'n_tgt',
            type: 'bezier',
            data: { edgeKind: 'branch', routingType: 'bezier' },
          },
          {
            id: 'e_conn',
            source: 'n_src',
            target: 'n_tgt',
            sourceHandle: 'top',
            targetHandle: 'bottom',
            type: 'straight',
            data: { edgeKind: 'connector', routingType: 'straight' },
          },
        ],
        selectedEdgeIds: new Set<string>(),
        isDark: false,
        isReading: false,
        onSelectEdge: () => {},
      })
    );
    expect(svgMarkup).toContain('M 156 424 ');
    expect(svgMarkup).toContain('M 78 400 L 322 160');
  });
});
