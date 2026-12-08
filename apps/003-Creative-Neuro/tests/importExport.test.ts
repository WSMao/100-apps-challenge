import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import * as exportUtils from '../src/utils/exportUtils.ts';
import { createStandaloneMindMapPayload } from '../src/engine/index.ts';

describe('Issue #42: .neuro.json Import/Export & Drop PNG/SVG Import', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
    exportUtils.registerExportStore(useProjectStore);
  });

  it('round-trips a multi-page project through exportProjectAsJson -> importProjectFromJson -> applyImportedProjectToStore without data loss', () => {
    const store = useProjectStore.getState();
    const customPageId = store.addPage('Architecture');
    const nodeId = store.addNode({
      type: 'shape',
      position: { x: 120, y: 240 },
      data: { label: 'API Gateway', shapeType: 'rounded', layoutMode: 'manual' },
    });
    const node2Id = store.addNode({
      type: 'shape',
      position: { x: 360, y: 240 },
      data: { label: 'Auth Service', shapeType: 'cylinder', layoutMode: 'manual' },
    });
    const edgeId = store.addEdge({
      source: nodeId,
      target: node2Id,
      label: 'HTTPS',
    });

    // Export current store to .neuro.json
    const jsonString = exportUtils.exportProjectAsJson();
    expect(typeof jsonString).toBe('string');

    // Reset store to a blank/different state
    store.createProject('Empty Target');
    expect(Object.keys(useProjectStore.getState().pages)).toHaveLength(1);

    // Import back from JSON
    const parsed = exportUtils.importProjectFromJson(jsonString);
    exportUtils.applyImportedProjectToStore(parsed);

    const restored = useProjectStore.getState();
    expect(restored.pages[customPageId]).toBeDefined();
    expect(restored.pages[customPageId].title).toBe('Architecture');
    expect(restored.nodes[nodeId]?.data.label).toBe('API Gateway');
    expect(restored.nodes[node2Id]?.data.label).toBe('Auth Service');
    expect(restored.edges[edgeId]?.label).toBe('HTTPS');
    expect(restored.activePageId).toBe(customPageId);
    // Temporal history should be cleared after project import
    expect(useProjectStore.temporal.getState().pastStates).toHaveLength(0);
  });

  it('imports .neuro.json File via importProjectFromFile and rejects PNG/SVG files', async () => {
    const jsonString = exportUtils.exportProjectAsJson();
    const jsonFile = new File([jsonString], 'workspace.neuro.json', {
      type: 'application/json',
    });

    const importFileFn = (exportUtils as Record<string, unknown>).importProjectFromFile as
      | ((input: File | Blob | string) => Promise<exportUtils.UnifiedExportPayload>)
      | undefined;

    expect(typeof importFileFn).toBe('function');
    const restored = await importFileFn!(jsonFile);
    expect(restored.project.id).toBe(useProjectStore.getState().project.id);

    const pngFile = new File([new Uint8Array([137, 80, 78, 71])], 'diagram.neuro.png', {
      type: 'image/png',
    });
    await expect(importFileFn!(pngFile)).rejects.toThrow(/\.neuro\.json/i);

    const svgFile = new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], 'diagram.neuro.svg', {
      type: 'image/svg+xml',
    });
    await expect(importFileFn!(svgFile)).rejects.toThrow(/\.neuro\.json/i);
  });

  it('removes PNG/SVG project-restoration import functions from exportUtils', () => {
    expect((exportUtils as Record<string, unknown>).importFromPngOrSvgMetadata).toBeUndefined();
    expect((exportUtils as Record<string, unknown>).restoreProjectFromPngMetadata).toBeUndefined();
  });

  it('exports WYSIWYG SVG paths matching smoothstep and bezier connector routing types', () => {
    const store = useProjectStore.getState();
    store.createProject('SVG WYSIWYG');
    const n1 = store.addNode({
      type: 'shape',
      position: { x: 0, y: 0 },
      width: 160,
      height: 60,
      data: { label: 'Source' },
    });
    const n2 = store.addNode({
      type: 'shape',
      position: { x: 320, y: 200 },
      width: 160,
      height: 60,
      data: { label: 'Target' },
    });
    store.addEdge({
      source: n1,
      target: n2,
      routingType: 'smoothstep',
      data: { routingType: 'smoothstep' },
    });

    const svg = exportUtils.exportCanvasAsSvg(undefined, false);
    // Must render a stepped <path>, NOT a single <line> from center to center
    expect(svg).toContain('<path ');
    expect(svg).not.toContain('<line ');
    expect(svg).not.toContain('data-neuro-payload');
  });

  it('exports WYSIWYG SVG shapes (cylinder, diamond, hexagon) and wraps multi-line text into tspan lines', () => {
    const store = useProjectStore.getState();
    store.createProject('SVG Shape & Wrap');
    store.addNode({
      type: 'shape',
      position: { x: 0, y: 0 },
      width: 120,
      height: 60,
      data: { label: 'IndexedDB\nAsset Store', shapeType: 'cylinder' },
    });
    store.addNode({
      type: 'shape',
      position: { x: 200, y: 0 },
      width: 120,
      height: 60,
      data: { label: 'Very Long Label That Wraps Two Lines', shapeType: 'diamond' },
    });

    const svg = exportUtils.exportCanvasAsSvg(undefined, false);
    // Cylinder uses <ellipse and <path, diamond uses <polygon
    expect(svg).toContain('<ellipse ');
    expect(svg).toContain('<polygon ');
    // Both explicit \n and long auto-wrapped text emit multiple <tspan> lines
    const tspanCount = (svg.match(/<tspan /g) || []).length;
    expect(tspanCount).toBeGreaterThanOrEqual(4);
  });

  it('resolves parentId absolute coordinates for Frame children, uses getSmoothStepPath/getBezierPath, and matches arrow marker colors', () => {
    const store = useProjectStore.getState();
    store.createProject('SVG Edge & Frame');
    const frameId = store.addNode({
      type: 'frame',
      position: { x: 200, y: 100 },
      width: 300,
      height: 220,
      data: { label: 'Frame' },
    });
    const childId = store.addNode({
      type: 'shape',
      parentId: frameId,
      position: { x: 40, y: 50 },
      width: 120,
      height: 60,
      data: { label: 'Child' },
    });
    const outsideId = store.addNode({
      type: 'shape',
      position: { x: 600, y: 150 },
      width: 120,
      height: 60,
      data: { label: 'Outside' },
    });
    store.addEdge({
      source: childId,
      target: outsideId,
      sourceHandle: 'right',
      targetHandle: 'left',
      data: { routingType: 'bezier', color: '#06b6d4' },
    });

    const svg = exportUtils.exportCanvasAsSvg(undefined, false);
    // Child node absolute x = 200 + 40 = 240 (rect x = 241)
    expect(svg).toContain('x="241"');
    // Bezier edge uses cubic curve C command
    expect(svg).toContain(' C');
    // Arrowhead marker uses the edge's custom color #06b6d4
    expect(svg).toContain('fill="#06b6d4"');
  });

  it('exports pure PNG by default without embedding project metadata unless embedProject is true', async () => {
    const pureRes = await exportUtils.exportCanvasAsPngWithMetadata(null);
    expect(pureRes.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(pureRes.compressedPayload.length).toBe(0);
    expect(pureRes.base64Payload).toBe('');

    const embeddedRes = await exportUtils.exportCanvasAsPngWithMetadata(null, undefined, {
      embedProject: true,
    });
    expect(embeddedRes.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(embeddedRes.compressedPayload.length).toBeGreaterThan(0);
    expect(embeddedRes.base64Payload.length).toBeGreaterThan(0);
  });

  it('exports standalone and nested MindMaps (shapes, curved edges, Boundaries, Summaries, images) cleanly in SVG and JSON round-trip', () => {
    const store = useProjectStore.getState();
    store.createProject('MindMap SVG & JSON');
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 60, y: 80 }, false));
    const mainId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
    const aId = store.addMindMapChild([mmId], mainId, 'Topic A')!;
    const bId = store.addMindMapChild([mmId], mainId, 'Topic B')!;
    store.updateMindMapInnerNode([mmId], aId, { data: { shapeType: 'diamond' } });
    store.addMindMapSummary([mmId], [aId, bId], 'AB Group');
    const bndId = store.addMindMapBoundary([mmId], [aId, bId], 'Boundary Box')!;
    const imgId = store.addMindMapInnerNode([mmId], {
      type: 'image',
      position: { x: 420, y: 40 },
      width: 100,
      height: 60,
      label: 'Img',
      data: { src: 'data:image/png;base64,iVBORw0KGgo=', assetId: 'asset-nested-mm' },
    })!;
    store.addMindMapConnector([mmId], { source: bndId, target: imgId, label: 'links' });
    const nestedId = store.addMindMapInnerNode([mmId], {
      type: 'mindmap',
      position: { x: 260, y: 180 },
      width: 240,
      height: 150,
      label: 'Nested Map',
    })!;
    const nestedMainId =
      useProjectStore
        .getState()
        .nodes[mmId].data.mindmap!.nodes.find((n) => n.id === nestedId)!
        .data.mindmap!.mainRootId!;
    store.addMindMapChild([mmId, nestedId], nestedMainId, 'Inner Leaf');

    const svg = exportUtils.exportCanvasAsSvg(undefined, false);
    expect(svg).toContain('Topic A');
    expect(svg).toContain('Boundary Box');
    expect(svg).toContain('<polygon '); // diamond inner node
    expect(svg).toContain('<image href="data:image/png;base64,iVBORw0KGgo="');
    expect(svg).toContain('Inner Leaf');
    expect(svg).toContain('links');
    expect(svg).toContain('marker-end="url(#neuro-arrow)"');

    // JSON export + re-import restores nested MindMap + Summary + Boundary + image assetId
    const exportedJson = exportUtils.exportProjectAsJson();
    expect(exportedJson).toContain('asset-nested-mm');
    const parsed = exportUtils.importProjectFromJson(exportedJson);
    useProjectStore.getState().resetToSeed();
    exportUtils.applyImportedProjectToStore(parsed);
    const restoredMm = useProjectStore.getState().nodes[mmId]?.data.mindmap;
    expect(restoredMm).toBeTruthy();
    expect(restoredMm!.boundaries.length).toBe(1);
    expect(restoredMm!.summaries.length).toBe(1);
    expect(
      restoredMm!.nodes
        .find((n) => n.id === nestedId)!
        .data.mindmap!.nodes.some((n) => n.data.label === 'Inner Leaf')
    ).toBe(true);
  });
});
