/**
 * Ticket #44: Image object with IndexedDB Asset store, universal resize, and double-click last-created type
 * Vertical TDD tests following rules.md Section 9.1 & .agents/skills/tdd/SKILL.md
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  CreativeNeuroDB,
  saveAsset,
  getAsset,
  deleteAsset,
  assetToDataUrl,
  dataUrlToBlob, openProjectId } from '../src/db/index.ts';
import {
  exportProjectAsJsonWithAssets,
  importProjectFromJson,
  restoreAssetsFromPayload,
} from '../src/utils/exportUtils.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { computeResizedBounds, type ResizeDirection } from '../src/components/canvas/nodes/ResizeHandles.tsx';
import { quickAddDirectionalNode } from '../src/components/canvas/nodes/ShapeNode.tsx';
import { importImageFile, importImageFileAsNode, importImageUrlAsNode, resolveImageSource } from '../src/utils/imageImport.ts';

// 1x1 transparent PNG bytes
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SAMPLE_PNG_DATA_URL = `data:image/png;base64,${SAMPLE_PNG_BASE64}`;

describe('Ticket #44 — Slice 1: IndexedDB Asset Store & .neuro.json Round-Trip', () => {
  let testDb: CreativeNeuroDB;

  beforeEach(() => {
    testDb = new CreativeNeuroDB();
    useProjectStore.getState().resetToSeed();
  });

  it('stores and retrieves binary Blob assets in the dedicated IndexedDB assets table', async () => {
    const { blob, mimeType } = dataUrlToBlob(SAMPLE_PNG_DATA_URL);
    expect(mimeType).toBe('image/png');
    expect(blob.size).toBeGreaterThan(0);

    const assetId = await saveAsset(
      {
        id: 'asset-test-1',
        projectId: 'proj-1',
        mimeType,
        blob,
        fileName: 'pixel.png',
        width: 1,
        height: 1,
        createdAt: 1700000000000,
      },
      testDb
    );

    expect(assetId).toBe('asset-test-1');
    const fetched = await getAsset('asset-test-1', openProjectId(), testDb);
    expect(fetched).toBeDefined();
    expect(fetched?.fileName).toBe('pixel.png');
    expect(fetched?.mimeType).toBe('image/png');

    const roundTrippedUrl = await assetToDataUrl(fetched!);
    expect(roundTrippedUrl.startsWith('data:image/png;base64,')).toBe(true);

    await deleteAsset('asset-test-1', openProjectId(), testDb);
    const afterDelete = await getAsset('asset-test-1', openProjectId(), testDb);
    expect(afterDelete).toBeUndefined();
  });

  it('embeds IndexedDB assets as Base64 Data URLs on .neuro.json export and restores them into IndexedDB on import', async () => {
    const store = useProjectStore.getState();
    const { blob, mimeType } = dataUrlToBlob(SAMPLE_PNG_DATA_URL);

    await saveAsset(
      {
        id: 'asset-img-42',
        projectId: store.project.id,
        mimeType,
        blob,
        fileName: 'diagram-ref.png',
        width: 320,
        height: 240,
        createdAt: Date.now(),
      },
      testDb
    );

    const imageNodeId = store.addNode({
      type: 'image',
      position: { x: 100, y: 120 },
      width: 320,
      height: 240,
      layoutMode: 'manual',
      data: {
        label: 'diagram-ref.png',
        assetId: 'asset-img-42',
        fileName: 'diagram-ref.png',
        naturalWidth: 320,
        naturalHeight: 240,
        layoutMode: 'manual',
      },
    });

    const urlImageNodeId = store.addNode({
      type: 'image',
      position: { x: 500, y: 120 },
      width: 200,
      height: 150,
      layoutMode: 'manual',
      data: {
        label: 'External Logo',
        src: 'https://example.com/logo.png',
        layoutMode: 'manual',
      },
    });

    const jsonStr = await exportProjectAsJsonWithAssets(useProjectStore.getState(), testDb);
    const parsed = JSON.parse(jsonStr);
    expect(parsed.assets).toBeDefined();
    expect(parsed.assets['asset-img-42']).toBeDefined();
    expect(parsed.assets['asset-img-42'].dataUrl).toBe(SAMPLE_PNG_DATA_URL);
    expect(parsed.nodes[imageNodeId].data.assetId).toBe('asset-img-42');
    expect(parsed.nodes[urlImageNodeId].data.src).toBe('https://example.com/logo.png');

    // Import into a fresh DB
    const freshDb = new CreativeNeuroDB();
    const importedPayload = importProjectFromJson(jsonStr);
    await restoreAssetsFromPayload(importedPayload, freshDb);

    const restoredAsset = await getAsset('asset-img-42', openProjectId(), freshDb);
    expect(restoredAsset).toBeDefined();
    expect(restoredAsset?.mimeType).toBe('image/png');
    expect(restoredAsset?.fileName).toBe('diagram-ref.png');
    expect(await assetToDataUrl(restoredAsset!)).toBe(SAMPLE_PNG_DATA_URL);
  });
});

describe('Ticket #44 — Slice 2: SelectionFilter Image Category & Double-Click Last-Created Type', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
  });

  it('includes image in SelectionFilter and supports toggling, resetting, and clearing', () => {
    const store = useProjectStore.getState();
    expect(store.selectionFilter.image).toBe(true);

    store.toggleSelectionFilterItem('image');
    expect(useProjectStore.getState().selectionFilter.image).toBe(false);

    store.resetSelectionFilter();
    expect(useProjectStore.getState().selectionFilter.image).toBe(true);

    store.clearSelectionFilter();
    expect(useProjectStore.getState().selectionFilter.image).toBe(false);
  });

  it('tracks lastCreatedNodeType across addNode calls and uses it for blank-canvas double-click creation', () => {
    expect(useProjectStore.getState().lastCreatedNodeType).toBe('shape');

    useProjectStore.getState().addNode({
      type: 'text',
      position: { x: 50, y: 50 },
      width: 200,
      height: 60,
      layoutMode: 'manual',
      data: { label: 'Note', layoutMode: 'manual' },
    });
    expect(useProjectStore.getState().lastCreatedNodeType).toBe('text');

    useProjectStore.getState().addNode({
      type: 'image',
      position: { x: 150, y: 150 },
      width: 240,
      height: 180,
      layoutMode: 'manual',
      data: { label: 'Photo', src: 'https://example.com/a.png', layoutMode: 'manual' },
    });
    expect(useProjectStore.getState().lastCreatedNodeType).toBe('image');

    // Freehand stroke should NOT overwrite lastCreatedNodeType to 'freehand'
    useProjectStore.getState().addNode({
      type: 'freehand',
      position: { x: 0, y: 0 },
      layoutMode: 'manual',
      data: { label: 'stroke', points: [[0, 0, 0.5]], layoutMode: 'manual' },
    });
    expect(useProjectStore.getState().lastCreatedNodeType).toBe('image');

    const spawnedId = useProjectStore.getState().spawnNodeForLastCreatedType({ x: 400, y: 300 });
    const spawned = useProjectStore.getState().nodes[spawnedId];
    expect(spawned).toBeDefined();
    expect(spawned.type).toBe('image');
  });

  it('tracks lastCreatedShapeType and applies it when spawnNodeForLastCreatedType spawns a shape', () => {
    expect(useProjectStore.getState().lastCreatedShapeType).toBe('rounded');

    useProjectStore.getState().addNode({
      type: 'shape',
      position: { x: 100, y: 100 },
      width: 150,
      height: 90,
      data: { label: 'Decision', shapeType: 'diamond', locked: false },
    });

    expect(useProjectStore.getState().lastCreatedNodeType).toBe('shape');
    expect(useProjectStore.getState().lastCreatedShapeType).toBe('diamond');

    const spawnedId = useProjectStore.getState().spawnNodeForLastCreatedType({ x: 500, y: 400 });
    const spawned = useProjectStore.getState().nodes[spawnedId];
    expect(spawned).toBeDefined();
    expect(spawned.type).toBe('shape');
    expect(spawned.data.shapeType).toBe('diamond');

    // Also verify another shape subtype like cylinder
    useProjectStore.getState().addNode({
      type: 'shape',
      position: { x: 200, y: 200 },
      width: 160,
      height: 60,
      data: { label: 'DB', shapeType: 'cylinder', locked: false },
    });
    expect(useProjectStore.getState().lastCreatedShapeType).toBe('cylinder');

    const spawnedCylinderId = useProjectStore.getState().spawnNodeForLastCreatedType({ x: 600, y: 400 });
    const spawnedCylinder = useProjectStore.getState().nodes[spawnedCylinderId];
    expect(spawnedCylinder.type).toBe('shape');
    expect(spawnedCylinder.data.shapeType).toBe('cylinder');
  });

  it('tracks lastCreatedDiagramKind and applies it when spawnNodeForLastCreatedType spawns a diagram', () => {
    expect(useProjectStore.getState().lastCreatedDiagramKind).toBe('flowchart');

    // Create a mindmap diagram
    useProjectStore.getState().addNode({
      type: 'diagram',
      position: { x: 120, y: 120 },
      width: 340,
      height: 240,
      data: {
        label: 'MindMap Diagram',
        diagramKind: 'mindmap',
        mermaidCode: 'mindmap\n  root((Central Topic))\n    Branch A',
        locked: false,
      },
    });

    expect(useProjectStore.getState().lastCreatedNodeType).toBe('diagram');
    expect(useProjectStore.getState().lastCreatedDiagramKind).toBe('mindmap');

    const spawnedMindmapId = useProjectStore.getState().spawnNodeForLastCreatedType({ x: 600, y: 300 });
    const spawnedMindmap = useProjectStore.getState().nodes[spawnedMindmapId];
    expect(spawnedMindmap).toBeDefined();
    expect(spawnedMindmap.type).toBe('diagram');
    expect(spawnedMindmap.data.diagramKind).toBe('mindmap');
    expect(spawnedMindmap.data.mermaidCode?.trimStart().startsWith('mindmap')).toBe(true);

    // Switch back to flowchart diagram
    useProjectStore.getState().addNode({
      type: 'diagram',
      position: { x: 140, y: 140 },
      width: 340,
      height: 260,
      data: {
        label: 'Flowchart',
        diagramKind: 'flowchart',
        mermaidCode: 'flowchart TD\n  A --> B',
        locked: false,
      },
    });
    expect(useProjectStore.getState().lastCreatedDiagramKind).toBe('flowchart');

    const spawnedFlowId = useProjectStore.getState().spawnNodeForLastCreatedType({ x: 700, y: 300 });
    const spawnedFlow = useProjectStore.getState().nodes[spawnedFlowId];
    expect(spawnedFlow.type).toBe('diagram');
    expect(spawnedFlow.data.diagramKind).toBe('flowchart');
    expect(spawnedFlow.data.mermaidCode?.trimStart().startsWith('flowchart')).toBe(true);
  });
});

describe('Ticket #44 — Slice 3: Universal 8-Direction Resize & Image Import + Connector Support', () => {
  let testDb: CreativeNeuroDB;

  beforeEach(() => {
    testDb = new CreativeNeuroDB();
    useProjectStore.getState().resetToSeed();
  });

  it('computes corner and edge resize bounds with min/max clamping and origin adjustment', () => {
    const start = { x: 100, y: 100, width: 200, height: 120 };
    const limits = { minWidth: 60, minHeight: 40, maxWidth: 1000, maxHeight: 1000 };

    // East edge
    expect(computeResizedBounds(start, 'e', 50, 30, limits)).toEqual({
      x: 100,
      y: 100,
      width: 250,
      height: 120,
    });

    // North-West corner (moves x/y when shrinking or growing)
    expect(computeResizedBounds(start, 'nw', -40, -20, limits)).toEqual({
      x: 60,
      y: 80,
      width: 240,
      height: 140,
    });

    // Clamping at minWidth when dragging West edge past minWidth
    expect(computeResizedBounds(start, 'w', 180, 0, limits)).toEqual({
      x: 240,
      y: 100,
      width: 60,
      height: 120,
    });

    // All 8 directions produce valid numeric bounds
    const dirs: ResizeDirection[] = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];
    for (const dir of dirs) {
      const res = computeResizedBounds(start, dir, 10, 10, limits);
      expect(res.width).toBeGreaterThanOrEqual(60);
      expect(res.height).toBeGreaterThanOrEqual(40);
    }
  });

  it('locks aspect ratio proportionally across all 8 directions when shiftKey is true', () => {
    // 2:1 aspect ratio
    const start = { x: 100, y: 100, width: 200, height: 100 };
    const limits = { minWidth: 60, minHeight: 40, maxWidth: 1000, maxHeight: 1000, shiftKey: true };

    // SE corner: dx=+100, dy=+10 -> dominant is width (300), height must scale to 150
    expect(computeResizedBounds(start, 'se', 100, 10, limits)).toEqual({
      x: 100,
      y: 100,
      width: 300,
      height: 150,
    });

    // NW corner: dx=-100, dy=-20 -> width 300, height 150, origin shifts to (0, 50)
    expect(computeResizedBounds(start, 'nw', -100, -20, limits)).toEqual({
      x: 0,
      y: 50,
      width: 300,
      height: 150,
    });

    // NE corner: dx=+40, dy=-10 -> width 240, height 120, y shifts to 80
    expect(computeResizedBounds(start, 'ne', 40, -10, limits)).toEqual({
      x: 100,
      y: 80,
      width: 240,
      height: 120,
    });

    // SW corner: dx=-40, dy=+10 -> width 240, height 120, x shifts to 60
    expect(computeResizedBounds(start, 'sw', -40, 10, limits)).toEqual({
      x: 60,
      y: 100,
      width: 240,
      height: 120,
    });

    // East edge: dx=+60 -> width 260, height 130
    expect(computeResizedBounds(start, 'e', 60, 0, limits)).toEqual({
      x: 100,
      y: 100,
      width: 260,
      height: 130,
    });

    // West edge: dx=-60 -> width 260, height 130, x shifts to 40
    expect(computeResizedBounds(start, 'w', -60, 0, limits)).toEqual({
      x: 40,
      y: 100,
      width: 260,
      height: 130,
    });

    // South edge: dy=+50 -> height 150, width 300
    expect(computeResizedBounds(start, 's', 0, 50, limits)).toEqual({
      x: 100,
      y: 100,
      width: 300,
      height: 150,
    });

    // North edge: dy=-50 -> height 150, width 300, y shifts to 50
    expect(computeResizedBounds(start, 'n', 0, -50, limits)).toEqual({
      x: 100,
      y: 50,
      width: 300,
      height: 150,
    });

    // Min clamping preserves aspect ratio: minHeight=40 -> minWidth=80 (not 60!)
    const clamped = computeResizedBounds(start, 'se', -180, -80, limits);
    expect(clamped).toEqual({
      x: 100,
      y: 100,
      width: 80,
      height: 40,
    });
  });

  it('imports image File and external URL into Image nodes backed by IndexedDB and connects them with Connectors', async () => {
    const { blob } = dataUrlToBlob(SAMPLE_PNG_DATA_URL);
    const file = new File([blob], 'architecture.png', { type: 'image/png' });

    const { nodeId: fileNodeId, assetId } = await importImageFileAsNode(
      file,
      { x: 120, y: 140 },
      useProjectStore.getState(),
      testDb
    );

    const fileNode = useProjectStore.getState().nodes[fileNodeId];
    expect(fileNode).toBeDefined();
    expect(fileNode.type).toBe('image');
    expect(fileNode.data.assetId).toBe(assetId);
    expect(fileNode.data.fileName).toBe('architecture.png');

    const storedAsset = await getAsset(assetId, openProjectId(), testDb);
    expect(storedAsset).toBeDefined();
    expect(storedAsset?.fileName).toBe('architecture.png');

    const urlNodeId = importImageUrlAsNode(
      'https://example.com/diagram.webp',
      { x: 520, y: 140 },
      useProjectStore.getState()
    );
    const urlNode = useProjectStore.getState().nodes[urlNodeId];
    expect(urlNode).toBeDefined();
    expect(urlNode.type).toBe('image');
    expect(urlNode.data.src).toBe('https://example.com/diagram.webp');

    // Connect two Image nodes with a Connector edge
    const edgeId = useProjectStore.getState().addEdge({
      source: fileNodeId,
      target: urlNodeId,
      sourceHandle: 'right',
      targetHandle: 'left',
      type: 'jump',
    });
    const edge = useProjectStore.getState().edges[edgeId];
    expect(edge).toBeDefined();
    expect(edge.source).toBe(fileNodeId);
    expect(edge.target).toBe(urlNodeId);
  });

  it('quickAddDirectionalNode from an ImageNode spawns a standard 160x60 non-transparent shape node', () => {
    const store = useProjectStore.getState();
    const imgId = store.addNode({
      type: 'image',
      position: { x: 100, y: 100 },
      width: 320,
      height: 240,
      data: { label: 'Photo', src: 'https://example.com/photo.png' },
    });

    const imgNode = useProjectStore.getState().nodes[imgId];
    expect(imgNode.data.backgroundColor).toBe('transparent');

    const res = quickAddDirectionalNode(imgId, 'right');
    expect(res).not.toBeNull();
    const spawned = useProjectStore.getState().nodes[res!.nodeId];
    expect(spawned).toBeDefined();
    expect(spawned.type).toBe('shape');
    expect(spawned.width).toBe(160);
    expect(spawned.height).toBe(60);
    expect(spawned.data.backgroundColor).not.toBe('transparent');

    const edge = useProjectStore.getState().edges[res!.edgeId!];
    expect(edge).toBeDefined();
    expect(edge.source).toBe(imgId);
    expect(edge.target).toBe(res!.nodeId);
    expect(edge.sourceHandle).toBe('right');
    expect(edge.targetHandle).toBe('left');
  });
});

describe('#99 follow-up: one shared image source / file-import implementation', () => {
  let testDb: CreativeNeuroDB;
  beforeEach(() => {
    testDb = new CreativeNeuroDB();
  });

  it('importImageFile stores the file as an asset and reports what a node needs', async () => {
    const { blob } = dataUrlToBlob(SAMPLE_PNG_DATA_URL);
    const file = new File([blob], 'shared.png', { type: 'image/png' });
    const imported = await importImageFile(file, 'proj-1', testDb);
    expect(imported.fileName).toBe('shared.png');
    expect(imported.label).toBe('shared.png');
    expect(imported.naturalWidth).toBeGreaterThan(0);
    const stored = await getAsset(imported.assetId, openProjectId(), testDb);
    expect(stored?.projectId).toBe('proj-1');
    expect(stored?.fileName).toBe('shared.png');
  });

  it('resolveImageSource resolves an asset id, falls back to src, and is null for nothing', async () => {
    const { blob } = dataUrlToBlob(SAMPLE_PNG_DATA_URL);
    const imported = await importImageFile(new File([blob], 'r.png', { type: 'image/png' }), 'proj-1', testDb);
    expect(await resolveImageSource({ assetId: imported.assetId }, testDb)).toBeTruthy();
    expect(await resolveImageSource({ assetId: 'missing-asset', src: 'https://example.com/x.png' }, testDb)).toBe(
      'https://example.com/x.png'
    );
    expect(await resolveImageSource({ src: 'https://example.com/y.png' }, testDb)).toBe('https://example.com/y.png');
    expect(await resolveImageSource({}, testDb)).toBeNull();
  });
});
