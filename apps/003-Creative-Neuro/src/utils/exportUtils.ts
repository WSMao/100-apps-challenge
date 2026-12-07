/**
 * Creative-Neuro Phase 1 All-in-One Web MVP
 * Multi-Format Exporter & Lossless Importer Utilities
 *
 * Supports:
 * 1. Project JSON (.neuro.json) export & import
 * 2. Mermaid Flowchart DSL (.mmd) export from active page scene graph
 * 3. Standalone Vector SVG (.neuro.svg) with embedded `data-neuro-payload` metadata
 * 4. High-Resolution PNG (.neuro.png) with embedded zlib/pako `tEXt` chunk metadata
 * 5. Unified file/string/binary import & store restoration
 */

import {
  getSmoothStepPath,
  getBezierPath,
  getStraightPath,
  Position,
} from '@xyflow/react';
import { collectAssetIdsFromNode, remapNodeAssetIds } from './pageClipboard.ts';
import type {
  Project,
  Board,
  Page,
  NeuroNode,
  NeuroEdge,
  FlowDirection,
  MindMapDocument,
  SerializedAsset,
  SerializedProjectPayload,
} from '../types/index.ts';
import {
  getLineArrowPoints,
} from '../engine/index.ts';
import {
  buildMindMapEdgePath,
  computeMindMapBoundaryBounds,
  computeMindMapSummaryBounds,
} from '../engine/mindmap/mindmapDocumentEngine.ts';
import { resolveImageCaptionConfig } from '../components/canvas/nodes/nodeStyleUtils.ts';
import type {
  ProjectRecord,
  ProjectState,
  ProjectActions,
} from '../store/projectStore.ts';
import {
  db,
  CreativeNeuroDB,
  getAsset,
  saveAsset,
  assetToDataUrl,
  dataUrlToBlob,
} from '../db/index.ts';
import { createSeedProject } from '../store/seedData.ts';
import {
  serializeMermaid,
  getNodeEndpoint,
  sampleEdgePolyline,
  buildConnectorGeometryPath,
  computeLabelPositionWithPlacement,
  estimateConnectorLabelSize,
  computeJumpArcsForPolyline,
  buildPolylineJumpSvgPath,
} from '../engine/index.ts';
import {
  compressPayload,
  deflateToBytes,
  embedPayloadInPngDataUrl,
  embedPayloadInSvg,
  FALLBACK_1X1_PNG_BASE64,
} from './pakoUtils.ts';

export interface UnifiedExportPayload extends SerializedProjectPayload, ProjectRecord {}

export interface PngExportResult {
  dataUrl: string;
  compressedPayload: Uint8Array;
  base64Payload: string;
}

type StoreAccessor = {
  getState: () => ProjectState & Partial<ProjectActions>;
};

let activeStoreAccessor: StoreAccessor | null = null;

/**
 * Registers the live Zustand store accessor for zero-argument export/import calls.
 */
export function registerExportStore(store: StoreAccessor): void {
  activeStoreAccessor = store;
}

// Non-blocking auto-registration of useProjectStore when running in browser/bundler
void import('../store/projectStore.ts')
  .then((mod) => {
    if (!activeStoreAccessor && mod.useProjectStore) {
      activeStoreAccessor = mod.useProjectStore;
    }
  })
  .catch(() => {
    // Headless Node environment without zustand; explicit arguments or seed fallback used
  });

function getStoreStateFallback(): Partial<ProjectState> {
  if (activeStoreAccessor) {
    return activeStoreAccessor.getState();
  }
  const seed = createSeedProject();
  return {
    project: seed.project,
    boards: seed.boards,
    pages: seed.pages,
    nodes: seed.nodes,
    edges: seed.edges,
    activePageId: seed.project.activePageId,
  };
}

// ============================================================================
// 1. Internal State Normalization Helpers
// ============================================================================

function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Normalizes store state, ProjectRecord, or SerializedProjectPayload into a unified payload.
 */
export function buildUnifiedProjectPayload(
  source?: Partial<ProjectState> | Partial<SerializedProjectPayload> | Partial<ProjectRecord>
): UnifiedExportPayload {
  const storeState = source ?? getStoreStateFallback();

  const rawProject: Partial<Project> =
    'project' in storeState && storeState.project
      ? storeState.project
      : (storeState as Partial<Project>);

  const boards: Record<string, Board> =
    ('boards' in storeState && storeState.boards ? storeState.boards : rawProject.boards) ?? {};

  const rawPages: Record<string, Page> =
    ('pages' in storeState && storeState.pages ? storeState.pages : rawProject.pages) ?? {};

  // Collect flat nodes and edges from top-level or nested page records
  const flatNodes: Record<string, NeuroNode> =
    'nodes' in storeState &&
    storeState.nodes &&
    typeof storeState.nodes === 'object' &&
    !Array.isArray(storeState.nodes)
      ? { ...(storeState.nodes as Record<string, NeuroNode>) }
      : {};

  const flatEdges: Record<string, NeuroEdge> =
    'edges' in storeState &&
    storeState.edges &&
    typeof storeState.edges === 'object' &&
    !Array.isArray(storeState.edges)
      ? { ...(storeState.edges as Record<string, NeuroEdge>) }
      : {};

  const normalizedPages: Record<string, Page> = {};

  for (const [pageId, page] of Object.entries(rawPages)) {
    if (!page) continue;

    // Merge any page-nested nodes/edges into flat dictionaries
    if (page.nodes && typeof page.nodes === 'object') {
      for (const [nid, n] of Object.entries(page.nodes)) {
        if (n && !flatNodes[nid]) {
          flatNodes[nid] = n;
        }
      }
    }
    if (page.edges && typeof page.edges === 'object') {
      for (const [eid, e] of Object.entries(page.edges)) {
        if (e && !flatEdges[eid]) {
          flatEdges[eid] = e;
        }
      }
    }

    const nodeIds =
      Array.isArray(page.nodeIds) && page.nodeIds.length > 0
        ? page.nodeIds
        : page.nodes
          ? Object.keys(page.nodes)
          : [];

    const edgeIds =
      Array.isArray(page.edgeIds) && page.edgeIds.length > 0
        ? page.edgeIds
        : page.edges
          ? Object.keys(page.edges)
          : [];

    const pageNodesRecord: Record<string, NeuroNode> = {};
    for (const nid of nodeIds) {
      if (flatNodes[nid]) {
        pageNodesRecord[nid] = flatNodes[nid];
      }
    }

    const pageEdgesRecord: Record<string, NeuroEdge> = {};
    for (const eid of edgeIds) {
      if (flatEdges[eid]) {
        pageEdgesRecord[eid] = flatEdges[eid];
      }
    }

    const title = page.title || page.name || 'Untitled Page';

    normalizedPages[pageId] = {
      ...page,
      id: pageId,
      projectId: page.projectId || rawProject.id || 'proj-1',
      boardId: page.boardId || rawProject.activeBoardId || 'board-1',
      title,
      name: page.name || title,
      order: typeof page.order === 'number' ? page.order : 0,
      viewport: page.viewport || { x: 0, y: 0, zoom: 1 },
      nodeIds,
      edgeIds,
      nodes: pageNodesRecord,
      edges: pageEdgesRecord,
      createdAt: page.createdAt || Date.now(),
      updatedAt: page.updatedAt || Date.now(),
    };
  }

  const pageIds =
    Array.isArray(rawProject.pageIds) && rawProject.pageIds.length > 0
      ? rawProject.pageIds
      : Object.keys(normalizedPages);

  const boardIds =
    Array.isArray(rawProject.boardIds) && rawProject.boardIds.length > 0
      ? rawProject.boardIds
      : Object.keys(boards);

  const activePageId =
    ('activePageId' in storeState && typeof storeState.activePageId === 'string'
      ? storeState.activePageId
      : rawProject.activePageId) ||
    pageIds[0] ||
    'page-1';

  const activeBoardId = rawProject.activeBoardId || boardIds[0] || 'board-1';

  const projectObj: Project = {
    id: rawProject.id || `proj-${Date.now()}`,
    name: rawProject.name || 'Creative-Neuro Project',
    description: rawProject.description || '',
    version: rawProject.version || '1.0.0',
    activeBoardId,
    boardIds,
    activePageId,
    pageIds,
    boards,
    pages: normalizedPages,
    createdAt: rawProject.createdAt || Date.now(),
    updatedAt: rawProject.updatedAt || Date.now(),
  };

  const rawAssets =
    'assets' in storeState &&
    storeState.assets &&
    typeof storeState.assets === 'object' &&
    !Array.isArray(storeState.assets)
      ? (storeState.assets as Record<string, SerializedAsset>)
      : undefined;

  return {
    ...projectObj,
    version: projectObj.version,
    project: projectObj,
    boards,
    pages: normalizedPages,
    nodes: flatNodes,
    edges: flatEdges,
    ...(rawAssets ? { assets: rawAssets } : {}),
    exportedAt: Date.now(),
  };
}

// ============================================================================
// 2. JSON Export & Import
// ============================================================================

/**
 * Serializes the project into a formatted `.neuro.json` string.
 */
export function exportProjectAsJson(
  source?: Partial<ProjectState> | Partial<SerializedProjectPayload> | Partial<ProjectRecord>
): string {
  const payload = buildUnifiedProjectPayload(source);
  return JSON.stringify(payload, null, 2);
}

/**
 * Serializes the project into `.neuro.json` and embeds any referenced IndexedDB assets
 * as Base64 Data URLs for single-file portability (ADR-0003).
 */
export async function exportProjectAsJsonWithAssets(
  source?: Partial<ProjectState> | Partial<SerializedProjectPayload> | Partial<ProjectRecord>,
  database: CreativeNeuroDB = db
): Promise<string> {
  const payload = buildUnifiedProjectPayload(source);
  const embeddedAssets: Record<string, SerializedAsset> = {
    ...(payload.assets ?? {}),
  };

  const referencedAssetIds = new Set<string>();
  for (const node of Object.values(payload.nodes)) {
    collectAssetIdsFromNode(node, referencedAssetIds);
  }

  for (const assetId of referencedAssetIds) {
    if (embeddedAssets[assetId]) continue;
    const record = await getAsset(assetId, database);
    if (!record) continue;
    const dataUrl = await assetToDataUrl(record);
    embeddedAssets[assetId] = {
      id: record.id,
      projectId: record.projectId,
      mimeType: record.mimeType,
      dataUrl,
      fileName: record.fileName,
      width: record.width,
      height: record.height,
      createdAt: record.createdAt,
    };
  }

  if (Object.keys(embeddedAssets).length > 0) {
    payload.assets = embeddedAssets;
  }

  return JSON.stringify(payload, null, 2);
}

/**
 * Restores any embedded Base64 Data URL assets from an imported `.neuro.json` payload
 * back into the IndexedDB `assets` table as binary Blobs.
 */
export async function restoreAssetsFromPayload(
  payload: SerializedProjectPayload,
  database: CreativeNeuroDB = db
): Promise<void> {
  if (!payload.assets || typeof payload.assets !== 'object') {
    return;
  }

  for (const asset of Object.values(payload.assets)) {
    if (!asset || typeof asset.id !== 'string' || typeof asset.dataUrl !== 'string') {
      continue;
    }
    const { blob, mimeType } = dataUrlToBlob(asset.dataUrl);
    await saveAsset(
      {
        id: asset.id,
        projectId: asset.projectId || payload.project.id,
        mimeType: asset.mimeType || mimeType,
        blob,
        fileName: asset.fileName,
        width: asset.width,
        height: asset.height,
        createdAt: asset.createdAt || Date.now(),
      },
      database
    );
  }
}

/**
 * Parses and validates a `.neuro.json` string, returning a normalized project payload.
 */
export function importProjectFromJson(jsonString: string): UnifiedExportPayload {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonString);
  } catch {
    throw new Error('Invalid JSON syntax in Creative-Neuro project file');
  }

  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid Creative-Neuro project schema');
  }

  const candidate = raw as Record<string, unknown>;
  const hasProjectEnvelope =
    candidate.project && typeof candidate.project === 'object';
  const hasTopLevelProject =
    typeof candidate.id === 'string' &&
    candidate.pages &&
    typeof candidate.pages === 'object';

  if (!hasProjectEnvelope && !hasTopLevelProject) {
    throw new Error('Invalid Creative-Neuro project schema');
  }

  return buildUnifiedProjectPayload(candidate as Partial<UnifiedExportPayload>);
}

/**
 * Applies an imported project payload directly into `useProjectStore`.
 */
export function applyImportedProjectToStore(payload: UnifiedExportPayload): void {
  void restoreAssetsFromPayload(payload);
  if (activeStoreAccessor) {
    const state = activeStoreAccessor.getState();
    if (typeof state.setProject === 'function') {
      state.setProject(
        payload.project,
        payload.pages,
        payload.nodes,
        payload.edges,
        payload.boards
      );
    }
    const temporal = (
      activeStoreAccessor as unknown as {
        temporal?: { getState: () => { clear: () => void } };
      }
    ).temporal;
    temporal?.getState().clear();
  }
}

function allocateNonCollidingId(
  prefix: string,
  preferredId: string,
  usedIds: Set<string>
): string {
  if (preferredId && !usedIds.has(preferredId)) {
    usedIds.add(preferredId);
    return preferredId;
  }
  let candidate = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  while (usedIds.has(candidate)) {
    candidate = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }
  usedIds.add(candidate);
  return candidate;
}

/**
 * Imports selected Pages (along with their nodes, edges, and embedded assets)
 * from a parsed `.neuro.json` payload into the active project in `useProjectStore`.
 * Remaps colliding Page/Node/Edge/Asset IDs and restores embedded assets into IndexedDB.
 */
export async function importPagesFromPayloadToStore(
  payload: UnifiedExportPayload,
  selectedPageIds: string[],
  database: CreativeNeuroDB = db
): Promise<string[]> {
  if (!activeStoreAccessor || selectedPageIds.length === 0) {
    return [];
  }

  const state = activeStoreAccessor.getState();
  const selectedSet = new Set(selectedPageIds);

  // Preserve source project page order, then append any extra selected IDs present in payload.pages
  const orderedSourcePageIds: string[] = [];
  for (const pid of payload.project?.pageIds || []) {
    if (selectedSet.has(pid) && payload.pages[pid] && !orderedSourcePageIds.includes(pid)) {
      orderedSourcePageIds.push(pid);
    }
  }
  for (const pid of selectedPageIds) {
    if (payload.pages[pid] && !orderedSourcePageIds.includes(pid)) {
      orderedSourcePageIds.push(pid);
    }
  }

  if (orderedSourcePageIds.length === 0) {
    return [];
  }

  const usedPageIds = new Set<string>(Object.keys(state.pages || {}));
  const usedNodeIds = new Set<string>(Object.keys(state.nodes || {}));
  const usedEdgeIds = new Set<string>(Object.keys(state.edges || {}));
  const usedAssetIds = new Set<string>();
  for (const existingNode of Object.values(state.nodes || {})) {
    collectAssetIdsFromNode(existingNode, usedAssetIds);
  }

  const pageIdMap = new Map<string, string>();
  const nodeIdMap = new Map<string, string>();
  const edgeIdMap = new Map<string, string>();
  const referencedAssetIds = new Set<string>();

  for (const oldPageId of orderedSourcePageIds) {
    const newPageId = allocateNonCollidingId('page', oldPageId, usedPageIds);
    pageIdMap.set(oldPageId, newPageId);

    const sourcePage = payload.pages[oldPageId];
    const sourceNodeIds =
      Array.isArray(sourcePage.nodeIds) && sourcePage.nodeIds.length > 0
        ? sourcePage.nodeIds
        : sourcePage.nodes
          ? Object.keys(sourcePage.nodes)
          : [];
    const sourceEdgeIds =
      Array.isArray(sourcePage.edgeIds) && sourcePage.edgeIds.length > 0
        ? sourcePage.edgeIds
        : sourcePage.edges
          ? Object.keys(sourcePage.edges)
          : [];

    for (const oldNodeId of sourceNodeIds) {
      const srcNode = payload.nodes[oldNodeId] || sourcePage.nodes?.[oldNodeId];
      if (!srcNode) continue;
      if (!nodeIdMap.has(oldNodeId)) {
        nodeIdMap.set(oldNodeId, allocateNonCollidingId('node', oldNodeId, usedNodeIds));
      }
      collectAssetIdsFromNode(srcNode, referencedAssetIds);
    }

    for (const oldEdgeId of sourceEdgeIds) {
      const srcEdge = payload.edges[oldEdgeId] || sourcePage.edges?.[oldEdgeId];
      if (!srcEdge) continue;
      if (!edgeIdMap.has(oldEdgeId)) {
        edgeIdMap.set(oldEdgeId, allocateNonCollidingId('edge', oldEdgeId, usedEdgeIds));
      }
    }
  }

  // Remap colliding Asset IDs and restore embedded assets into IndexedDB
  const assetIdMap = new Map<string, string>();
  for (const oldAssetId of referencedAssetIds) {
    const existingInDb = await getAsset(oldAssetId, database);
    if (existingInDb || usedAssetIds.has(oldAssetId)) {
      const newAssetId = allocateNonCollidingId('asset', '', usedAssetIds);
      assetIdMap.set(oldAssetId, newAssetId);
    } else {
      usedAssetIds.add(oldAssetId);
      assetIdMap.set(oldAssetId, oldAssetId);
    }
  }

  if (payload.assets && typeof payload.assets === 'object') {
    for (const oldAssetId of referencedAssetIds) {
      const asset = payload.assets[oldAssetId];
      if (!asset || typeof asset.dataUrl !== 'string') continue;
      const targetAssetId = assetIdMap.get(oldAssetId) || oldAssetId;
      const { blob, mimeType } = dataUrlToBlob(asset.dataUrl);
      await saveAsset(
        {
          id: targetAssetId,
          projectId: state.project.id,
          mimeType: asset.mimeType || mimeType,
          blob,
          fileName: asset.fileName,
          width: asset.width,
          height: asset.height,
          createdAt: asset.createdAt || Date.now(),
        },
        database
      );
    }
  }

  const pagesToAdd: Page[] = [];
  const nodesToAdd: Record<string, NeuroNode> = {};
  const edgesToAdd: Record<string, NeuroEdge> = {};

  for (const oldPageId of orderedSourcePageIds) {
    const sourcePage = payload.pages[oldPageId];
    const newPageId = pageIdMap.get(oldPageId)!;

    const sourceNodeIds =
      Array.isArray(sourcePage.nodeIds) && sourcePage.nodeIds.length > 0
        ? sourcePage.nodeIds
        : sourcePage.nodes
          ? Object.keys(sourcePage.nodes)
          : [];
    const sourceEdgeIds =
      Array.isArray(sourcePage.edgeIds) && sourcePage.edgeIds.length > 0
        ? sourcePage.edgeIds
        : sourcePage.edges
          ? Object.keys(sourcePage.edges)
          : [];

    const newPageNodeIds: string[] = [];
    const newPageNodesRecord: Record<string, NeuroNode> = {};
    for (const oldNodeId of sourceNodeIds) {
      const srcNode = payload.nodes[oldNodeId] || sourcePage.nodes?.[oldNodeId];
      if (!srcNode) continue;
      const newNodeId = nodeIdMap.get(oldNodeId)!;
      const cloned = structuredClone(srcNode);
      const remappedAssetNode = remapNodeAssetIds(cloned, assetIdMap);
      const nextNode: NeuroNode = {
        ...remappedAssetNode,
        id: newNodeId,
        ...(remappedAssetNode.parentId
          ? { parentId: nodeIdMap.get(remappedAssetNode.parentId) ?? remappedAssetNode.parentId }
          : {}),
        data: {
          ...remappedAssetNode.data,
          ...(remappedAssetNode.data.targetPageId
            ? {
                targetPageId:
                  pageIdMap.get(remappedAssetNode.data.targetPageId) ??
                  remappedAssetNode.data.targetPageId,
              }
            : {}),
        },
      };
      newPageNodeIds.push(newNodeId);
      newPageNodesRecord[newNodeId] = nextNode;
      nodesToAdd[newNodeId] = nextNode;
    }

    const newPageEdgeIds: string[] = [];
    const newPageEdgesRecord: Record<string, NeuroEdge> = {};
    for (const oldEdgeId of sourceEdgeIds) {
      const srcEdge = payload.edges[oldEdgeId] || sourcePage.edges?.[oldEdgeId];
      if (!srcEdge) continue;
      const newEdgeId = edgeIdMap.get(oldEdgeId)!;
      const cloned = structuredClone(srcEdge);
      const nextEdge: NeuroEdge = {
        ...cloned,
        id: newEdgeId,
        source: nodeIdMap.get(cloned.source) ?? cloned.source,
        target: nodeIdMap.get(cloned.target) ?? cloned.target,
      };
      newPageEdgeIds.push(newEdgeId);
      newPageEdgesRecord[newEdgeId] = nextEdge;
      edgesToAdd[newEdgeId] = nextEdge;
    }

    const title = sourcePage.title || sourcePage.name || 'Untitled Page';
    pagesToAdd.push({
      ...structuredClone(sourcePage),
      id: newPageId,
      projectId: state.project.id,
      title,
      name: sourcePage.name || title,
      hidden: false,
      nodeIds: newPageNodeIds,
      edgeIds: newPageEdgeIds,
      nodes: newPageNodesRecord,
      edges: newPageEdgesRecord,
    });
  }

  if (typeof state.importPages === 'function') {
    state.importPages(pagesToAdd, nodesToAdd, edgesToAdd);
  }
  return pagesToAdd.map((p) => p.id);
}

// ============================================================================
// 3. Mermaid DSL Export
// ============================================================================

/**
 * Exports a page (or the active store page) into valid Mermaid Flowchart syntax.
 */
export function exportPageAsMermaid(
  direction: FlowDirection = 'TB',
  pageId?: string,
  source?: Partial<ProjectState>
): string {
  const state = source ?? getStoreStateFallback();
  const targetPageId = pageId || state.activePageId || 'page-1';
  const page = state.pages?.[targetPageId];

  if (!page) {
    return `flowchart ${direction}`;
  }

  const pageNodes: NeuroNode[] =
    page.nodes && Object.keys(page.nodes).length > 0
      ? Object.values(page.nodes)
      : (page.nodeIds || [])
          .map((id) => state.nodes?.[id])
          .filter((n): n is NeuroNode => Boolean(n));

  const pageEdges: NeuroEdge[] =
    page.edges && Object.keys(page.edges).length > 0
      ? Object.values(page.edges)
      : (page.edgeIds || [])
          .map((id) => state.edges?.[id])
          .filter((e): e is NeuroEdge => Boolean(e));

  return serializeMermaid(pageNodes, pageEdges, direction);
}

export const exportMermaid = exportPageAsMermaid;

// ============================================================================
// 4. Standalone Vector SVG Export (with Embedded Pako Metadata)
// ============================================================================

function normalizeExportShapeType(raw?: string): string {
  const s = raw?.toLowerCase().replace(/[-_ ]/g, '') || 'rectangle';
  if (s === 'rect' || s === 'rectangle') return 'rectangle';
  if (s === 'round' || s === 'rounded') return 'rounded';
  if (s === 'stadium' || s === 'pill') return 'stadium';
  if (s === 'diamond') return 'diamond';
  if (s === 'circle') return 'circle';
  if (s === 'cylinder' || s === 'database') return 'cylinder';
  if (s === 'subroutine') return 'subroutine';
  if (s === 'asymmetry' || s === 'asymmetric' || s === 'note' || s === 'flag') return 'asymmetry';
  if (s.includes('trapezoid')) return 'inverted_trapezoid';
  if (s === 'parallelogram') return 'parallelogram';
  if (s === 'hexagon') return 'hexagon';
  return 'rectangle';
}

function renderShapeSvgGeometry(
  x: number,
  y: number,
  W: number,
  H: number,
  rawShapeType: string | undefined,
  fill: string,
  stroke: string,
  strokeWidth: number,
  nodeData?: NeuroNode['data']
): string {
  const shapeType = normalizeExportShapeType(rawShapeType);
  const attrs = `fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"`;

  switch (shapeType) {
    case 'rounded':
      return `<rect x="${x + 1}" y="${y + 1}" width="${W - 2}" height="${H - 2}" rx="16" ry="16" ${attrs}/>`;
    case 'stadium': {
      const r = (H - 2) / 2;
      return `<rect x="${x + 1}" y="${y + 1}" width="${W - 2}" height="${H - 2}" rx="${r}" ry="${r}" ${attrs}/>`;
    }
    case 'diamond':
      return `<polygon points="${x + W / 2},${y + 1} ${x + W - 1},${y + H / 2} ${x + W / 2},${y + H - 1} ${x + 1},${y + H / 2}" ${attrs}/>`;
    case 'circle':
      return `<ellipse cx="${x + W / 2}" cy="${y + H / 2}" rx="${(W - 2) / 2}" ry="${(H - 2) / 2}" ${attrs}/>`;
    case 'cylinder': {
      const ry = Math.min(10, H / 5);
      const rx = (W - 2) / 2;
      return `<g ${attrs}><path d="M ${x + 1},${y + ry} L ${x + 1},${y + H - ry} A ${rx} ${ry} 0 0 0 ${x + W - 1},${y + H - ry} L ${x + W - 1},${y + ry}"/><ellipse cx="${x + W / 2}" cy="${y + ry}" rx="${rx}" ry="${ry}"/><path d="M ${x + 1},${y + ry} A ${rx} ${ry} 0 0 0 ${x + W - 1},${y + ry}" fill="none"/></g>`;
    }
    case 'subroutine':
      return `<g ${attrs}><rect x="${x + 1}" y="${y + 1}" width="${W - 2}" height="${H - 2}" rx="2"/><line x1="${x + 12}" y1="${y + 1}" x2="${x + 12}" y2="${y + H - 1}"/><line x1="${x + W - 12}" y1="${y + 1}" x2="${x + W - 12}" y2="${y + H - 1}"/></g>`;
    case 'asymmetry': {
      const notch = 14;
      return `<polygon points="${x + 1},${y + 1} ${x + W - notch},${y + 1} ${x + W - 1},${y + H / 2} ${x + W - notch},${y + H - 1} ${x + 1},${y + H - 1} ${x + notch},${y + H / 2}" ${attrs}/>`;
    }
    case 'inverted_trapezoid': {
      const inset = 16;
      return `<polygon points="${x + 1},${y + 1} ${x + W - 1},${y + 1} ${x + W - inset},${y + H - 1} ${x + inset},${y + H - 1}" ${attrs}/>`;
    }
    case 'parallelogram': {
      const skew = 18;
      return `<polygon points="${x + skew},${y + 1} ${x + W - 1},${y + 1} ${x + W - skew},${y + H - 1} ${x + 1},${y + H - 1}" ${attrs}/>`;
    }
    case 'hexagon': {
      const off = 16;
      return `<polygon points="${x + off},${y + 1} ${x + W - off},${y + 1} ${x + W - 1},${y + H / 2} ${x + W - off},${y + H - 1} ${x + off},${y + H - 1} ${x + 1},${y + H / 2}" ${attrs}/>`;
    }
    case 'rectangle':
    default:
      return `<rect x="${x + 1}" y="${y + 1}" width="${W - 2}" height="${H - 2}" rx="4" ry="4" ${attrs}/>`;
  }
}

function estimateCharWidth(ch: string, fontSize: number): number {
  return ch.charCodeAt(0) > 255 ? fontSize * 0.98 : fontSize * 0.56;
}

function estimateTextWidth(text: string, fontSize: number): number {
  let w = 0;
  for (const ch of text) {
    w += estimateCharWidth(ch, fontSize);
  }
  return w;
}

function wrapSvgLabelLines(label: string, maxWidth: number, fontSize: number): string[] {
  const paragraphs = label.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const tokens = para.split(/(\s+)/);
    let current = '';
    for (const token of tokens) {
      if (!token) continue;
      const candidate = current + token;
      if (estimateTextWidth(candidate.trimEnd(), fontSize) <= maxWidth || current === '') {
        if (estimateTextWidth(candidate.trimEnd(), fontSize) > maxWidth) {
          let chunk = '';
          for (const ch of token) {
            if (chunk && estimateTextWidth(chunk + ch, fontSize) > maxWidth) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = candidate;
        }
      } else {
        lines.push(current.trimEnd());
        current = token.trimStart();
      }
    }
    if (current.trimEnd()) {
      lines.push(current.trimEnd());
    }
  }

  return lines.length > 0 ? lines : [''];
}

function renderSvgMultiLineText(
  label: string,
  x: number,
  centerY: number,
  maxWidth: number,
  fontSize: number,
  fill: string,
  textAlign: 'left' | 'center' | 'right' = 'center',
  nodeX: number = x,
  nodeWidth: number = maxWidth
): string {
  const lines = wrapSvgLabelLines(label, maxWidth, fontSize);
  const lineHeight = fontSize * 1.25;
  const startY = centerY - ((lines.length - 1) * lineHeight) / 2;
  const anchor = textAlign === 'left' ? 'start' : textAlign === 'right' ? 'end' : 'middle';
  const textX =
    textAlign === 'left'
      ? nodeX + 10
      : textAlign === 'right'
        ? nodeX + nodeWidth - 10
        : x;

  const tspans = lines
    .map(
      (line, i) =>
        `<tspan x="${textX}" y="${(startY + i * lineHeight).toFixed(1)}" dominant-baseline="middle">${escapeXml(line)}</tspan>`
    )
    .join('');

  return `<text x="${textX}" y="${startY.toFixed(1)}" fill="${fill}" font-family="Inter, system-ui, sans-serif" font-size="${fontSize}" text-anchor="${anchor}">${tspans}</text>`;
}

/**
 * Generates a standalone vector SVG document for a given page or the current active page,
 * including SVG line jumps and embedded compressed project metadata (`data-neuro-payload`).
 */
/**
 * Renders a set of objects and Connectors to SVG markup (absolute geometry resolved through
 * `parentId`). Used for a Page and, recursively, for the document of every Diagram on it, so an
 * object inside a Diagram (Shape / Text / Frame / Image with its Caption / Line ...) exports with
 * exactly the same markup as the same object on the Page.
 */
function renderGraphSvgBody(
  nodes: NeuroNode[],
  edges: NeuroEdge[],
  nodeMapRecord: Record<string, NeuroNode>,
  pageLineJump: boolean
): {
  minX: number;
  minY: number;
  viewWidth: number;
  viewHeight: number;
  edgeSvgs: string[];
  nodeSvgs: string[];
  markerColors: Map<string, string>;
} {
  // Resolve absolute positions (walking parentId for Frame children) and filter hidden children of collapsed Frames
  const isNodeHiddenByCollapsedFrame = (node: NeuroNode): boolean => {
    let curr = node.parentId;
    const seen = new Set<string>();
    while (curr && !seen.has(curr)) {
      seen.add(curr);
      const parent = nodeMapRecord[curr];
      if (!parent) break;
      if (parent.type === 'frame' && parent.data?.isCollapsed) return true;
      curr = parent.parentId;
    }
    return false;
  };

  const absNodeMap: Record<string, NeuroNode> = {};
  const visibleNodes: NeuroNode[] = [];
  for (const n of nodes) {
    if (isNodeHiddenByCollapsedFrame(n)) continue;
    let absX = n.position.x;
    let absY = n.position.y;
    let curr = n.parentId;
    const seen = new Set<string>();
    while (curr && !seen.has(curr)) {
      seen.add(curr);
      const parent = nodeMapRecord[curr];
      if (!parent) break;
      absX += parent.position.x;
      absY += parent.position.y;
      curr = parent.parentId;
    }
    const isCollapsedFrame = n.type === 'frame' && Boolean(n.data?.isCollapsed);
    const resolvedNode: NeuroNode = {
      ...n,
      position: { x: absX, y: absY },
      width: isCollapsedFrame ? 180 : n.width,
      height: isCollapsedFrame ? 44 : n.height,
    };
    absNodeMap[n.id] = resolvedNode;
    visibleNodes.push(resolvedNode);
  }

  // Compute bounding box for viewBox using resolved absolute coordinates
  let minX = 0;
  let minY = 0;
  let maxX = 2000;
  let maxY = 2000;

  if (visibleNodes.length > 0) {
    minX = Math.min(0, ...visibleNodes.map((n) => n.position.x - 60));
    minY = Math.min(0, ...visibleNodes.map((n) => n.position.y - 60));
    maxX = Math.max(
      1200,
      ...visibleNodes.map((n) => n.position.x + (n.width ?? 160) + 100)
    );
    maxY = Math.max(
      800,
      ...visibleNodes.map((n) => n.position.y + (n.height ?? 60) + 100)
    );
  }

  const viewWidth = Math.max(800, Math.round(maxX - minX));
  const viewHeight = Math.max(600, Math.round(maxY - minY));

  const handleToSide = (
    handleId: string | null | undefined,
    fallback: 'top' | 'bottom' | 'left' | 'right'
  ): 'top' | 'bottom' | 'left' | 'right' => {
    if (!handleId) return fallback;
    const clean = handleId.replace('-plus', '');
    if (clean === 'top' || clean === 'right' || clean === 'bottom' || clean === 'left') {
      return clean;
    }
    return fallback;
  };

  const sideToPosition = (side: 'top' | 'bottom' | 'left' | 'right'): Position => {
    switch (side) {
      case 'top':
        return Position.Top;
      case 'right':
        return Position.Right;
      case 'left':
        return Position.Left;
      case 'bottom':
      default:
        return Position.Bottom;
    }
  };

  // Sample WYSIWYG polylines for every visible edge (matching JumpConnectorEdge.tsx)
  const edgeEntries = edges
    .map((e) => {
      const src = absNodeMap[e.source];
      const tgt = absNodeMap[e.target];
      if (!src || !tgt) return null;
      const sourceSide = e.data?.sourceAnchor?.side ?? handleToSide(e.sourceHandle, 'bottom');
      const targetSide = e.data?.targetAnchor?.side ?? handleToSide(e.targetHandle, 'top');
      const p1 = getNodeEndpoint(src, e.sourceHandle ?? sourceSide, true, e.data?.sourceAnchor);
      const p2 = getNodeEndpoint(tgt, e.targetHandle ?? targetSide, false, e.data?.targetAnchor);
      const rawRouting = e.data?.routingType || 'smoothstep';
      const routingType = (rawRouting as string) === 'jump' ? 'straight' : rawRouting;
      const pts = sampleEdgePolyline({
        p1,
        p2,
        sourceSide,
        targetSide,
        routingType,
        geometry: e.data?.geometry,
      });
      return { edge: e, p1, p2, sourceSide, targetSide, routingType, pts };
    })
    .filter(
      (
        entry
      ): entry is {
        edge: NeuroEdge;
        p1: { x: number; y: number };
        p2: { x: number; y: number };
        sourceSide: 'top' | 'bottom' | 'left' | 'right';
        targetSide: 'top' | 'bottom' | 'left' | 'right';
        routingType: 'smoothstep' | 'bezier' | 'straight';
        pts: Array<{ x: number; y: number }>;
      } => Boolean(entry && entry.pts.length >= 2)
    );

  // Render edges using exact React Flow paths (or polyline + Line Jump arcs when crossing)
  const otherPolylineItems = edgeEntries.map((entry) => ({
    id: entry.edge.id,
    points: entry.pts,
  }));

  const markerColors = new Map<string, string>();
  const getMarkerId = (color: string): string => {
    const id =
      color.toLowerCase() === '#64748b'
        ? 'neuro-arrow'
        : `neuro-arrow-${color.replace(/[^a-zA-Z0-9]/g, '') || 'default'}`;
    if (!markerColors.has(id)) {
      markerColors.set(id, color);
    }
    return id;
  };

  const edgeSvgs = edgeEntries.map(({ edge: e, p1, p2, sourceSide, targetSide, routingType, pts }) => {
    const stroke = e.data?.color || e.style?.stroke || '#64748b';
    const strokeWidth = e.data?.strokeWidth || e.style?.strokeWidth || 2;
    const hasArrowEnd = e.data?.arrowEnd !== false;
    const hasArrowStart = Boolean(e.data?.arrowStart);
    const markerId = getMarkerId(stroke);
    const markerEndAttr = hasArrowEnd ? ` marker-end="url(#${markerId})"` : '';
    const markerStartAttr = hasArrowStart ? ` marker-start="url(#${markerId})"` : '';
    const strokeDash =
      e.data?.lineStyle === 'dashed'
        ? ' stroke-dasharray="6 6"'
        : e.data?.lineStyle === 'dotted'
        ? ' stroke-dasharray="2 4"'
        : '';

    const jumpArcs = pageLineJump
      ? computeJumpArcsForPolyline(e.id, pts, otherPolylineItems)
      : new Map();

    const customGeo = buildConnectorGeometryPath({
      p1,
      p2,
      sourceSide,
      targetSide,
      routingType,
      geometry: e.data?.geometry,
      borderRadius: 4,
    });

    let d: string;
    if (jumpArcs.size > 0) {
      d = buildPolylineJumpSvgPath(pts, jumpArcs);
    } else if (customGeo.path) {
      d = customGeo.path;
    } else if (routingType === 'bezier') {
      [d] = getBezierPath({
        sourceX: p1.x,
        sourceY: p1.y,
        sourcePosition: sideToPosition(sourceSide),
        targetX: p2.x,
        targetY: p2.y,
        targetPosition: sideToPosition(targetSide),
      });
    } else if (routingType === 'straight') {
      [d] = getStraightPath({
        sourceX: p1.x,
        sourceY: p1.y,
        targetX: p2.x,
        targetY: p2.y,
      });
    } else {
      [d] = getSmoothStepPath({
        sourceX: p1.x,
        sourceY: p1.y,
        sourcePosition: sideToPosition(sourceSide),
        targetX: p2.x,
        targetY: p2.y,
        targetPosition: sideToPosition(targetSide),
        borderRadius: 4,
      });
    }

    const pathEl = `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${strokeDash}${markerEndAttr}${markerStartAttr}/>`;

    const edgeLabel = e.data?.label || e.label;
    if (edgeLabel) {
      const labelT = typeof e.data?.labelT === 'number' ? e.data.labelT : 0.5;
      const placement = e.data?.labelPlacement || 'on-line';
      const lStyle = e.data?.labelStyle || {};
      const fontSize = lStyle.fontSize || 11;
      const textColor = lStyle.color || '#475569';
      const labelSize = estimateConnectorLabelSize(edgeLabel, fontSize);
      const pos = computeLabelPositionWithPlacement(pts, labelT, placement, {
        ...labelSize,
        gap: 10,
      });
      const maskBg = lStyle.backgroundColor || '#f8fafc';
      const estW = labelSize.width;
      const estH = labelSize.height;
      const maskRect =
        placement === 'on-line' || lStyle.backgroundColor
          ? `<rect data-edge-label-mask="${placement === 'on-line' ? 'true' : 'false'}" x="${(pos.x - estW / 2).toFixed(1)}" y="${(pos.y - estH / 2).toFixed(1)}" width="${estW.toFixed(1)}" height="${estH.toFixed(1)}" rx="4" fill="${escapeXml(maskBg)}"/>`
          : '';
      return `${pathEl}${maskRect}<text x="${pos.x.toFixed(1)}" y="${pos.y.toFixed(1)}" dominant-baseline="middle" fill="${escapeXml(textColor)}" font-family="Inter, system-ui, sans-serif" font-size="${fontSize}" text-anchor="middle">${escapeXml(edgeLabel)}</text>`;
    }
    return pathEl;
  });

  // Sort visible nodes by zIndex ascending (frames behind regular nodes on ties)
  const sortedNodes = [...visibleNodes].sort((a, b) => {
    const za = a.zIndex ?? (a.type === 'frame' ? 0 : 1);
    const zb = b.zIndex ?? (b.type === 'frame' ? 0 : 1);
    return za - zb;
  });

  // Render nodes
  const nodeSvgs = sortedNodes.map((n) => {
    const x = n.position.x;
    const y = n.position.y;
    const w = n.width ?? 160;
    const h = n.height ?? 60;
    const isText = n.type === 'text';
    const isFrame = n.type === 'frame';
    const fill =
      n.data.backgroundColor ||
      n.data.style?.backgroundColor ||
      (isText ? 'none' : isFrame ? 'rgba(226, 232, 240, 0.55)' : '#2563eb');
    const stroke =
      n.data.borderColor ||
      n.data.style?.borderColor ||
      (isText ? 'none' : isFrame ? '#94a3b8' : '#1e40af');
    const textColor =
      n.data.color ||
      n.data.style?.color ||
      (isText || isFrame ? '#0f172a' : '#ffffff');
    const rawLabel = n.data.label || n.data.title || n.id;
    const safeLabel = escapeXml(rawLabel);
    const opacityAttr =
      typeof n.data.opacity === 'number' && n.data.opacity < 1
        ? ` opacity="${n.data.opacity}"`
        : '';

    if (n.type === 'freehand' && Array.isArray(n.data.points) && n.data.points.length > 1) {
      const pts = n.data.points
        .map((pt) => `${(x + pt[0]).toFixed(1)},${(y + pt[1]).toFixed(1)}`)
        .join(' ');
      const freehandColor = n.data.strokeColor || n.data.color || '#ef4444';
      return `<polyline points="${pts}" fill="none" stroke="${freehandColor}" stroke-width="${n.data.strokeWidth || 3}" stroke-linecap="round" stroke-linejoin="round"${opacityAttr}/>`;
    }

    if (n.type === 'image') {
      const imageEl = n.data.src
        ? `<image href="${escapeXml(n.data.src)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/>`
        : '';
      const cap = resolveImageCaptionConfig(n.data);
      let captionEl = '';
      if (cap.caption.trim()) {
        const lineHeight = cap.fontSize * 1.25;
        const gap = 8;
        const lines =
          cap.captionOverflow === 'wrap'
            ? wrapSvgLabelLines(cap.caption, Math.max(24, w - 8), cap.fontSize)
            : [cap.caption];
        const totalHeight = lines.length * lineHeight;
        const startY =
          cap.captionPosition === 'top'
            ? y - gap - totalHeight + lineHeight / 2
            : y + h + gap + lineHeight / 2;
        const anchor =
          cap.textAlign === 'left' ? 'start' : cap.textAlign === 'right' ? 'end' : 'middle';
        const textX =
          cap.textAlign === 'left' ? x : cap.textAlign === 'right' ? x + w : x + w / 2;
        const fill = cap.color || '#334155';
        const tspans = lines
          .map(
            (line, i) =>
              `<tspan x="${textX}" y="${(startY + i * lineHeight).toFixed(1)}" dominant-baseline="middle">${escapeXml(line)}</tspan>`
          )
          .join('');
        const textEl = `<text x="${textX}" y="${startY.toFixed(1)}" fill="${escapeXml(fill)}" font-family="Inter, system-ui, sans-serif" font-size="${cap.fontSize}" text-anchor="${anchor}">${tspans}</text>`;
        if (cap.captionOverflow === 'truncate') {
          const clipId = `clip-caption-${escapeXml(n.id)}`;
          captionEl = `<defs><clipPath id="${clipId}"><rect x="${x}" y="${(startY - lineHeight).toFixed(1)}" width="${w}" height="${(lineHeight * 1.8).toFixed(1)}"/></clipPath></defs><g clip-path="url(#${clipId})">${textEl}</g>`;
        } else {
          captionEl = textEl;
        }
      }
      if (imageEl || captionEl) {
        return `<g data-node-id="${escapeXml(n.id)}"${opacityAttr}>${imageEl}${captionEl}</g>`;
      }
    }

    if (n.type === 'diagram' && n.data.diagram) {
      const doc = n.data.diagram;
      const innerNodes = doc.nodes.filter((m) => !m.hidden);
      const innerRecord: Record<string, NeuroNode> = {};
      for (const m of innerNodes) innerRecord[m.id] = m;
      const innerEdges = doc.edges.filter((e) => !(e as { hidden?: boolean }).hidden);
      const inner = renderGraphSvgBody(innerNodes, innerEdges, innerRecord, doc.lineJumpsEnabled ?? false);
      const headerH = 34;
      const vx = doc.viewport?.x ?? 0;
      const vy = doc.viewport?.y ?? 0;
      const vz = doc.viewport?.zoom ?? 1;
      const dgFill = n.data.backgroundColor && n.data.backgroundColor !== 'transparent' ? n.data.backgroundColor : 'none';
      const dgStroke = n.data.borderColor && n.data.borderColor !== 'transparent' ? n.data.borderColor : '#cbd5e1';
      const clipId = `dg-clip-${escapeXml(n.id).replace(/[^A-Za-z0-9_-]/g, '_')}`;
      const innerMarkerDefs = Array.from(inner.markerColors.entries())
        .map(
          ([mid, color]) =>
            `<marker id="${mid}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${color}"/></marker>`
        )
        .join('');
      return `<g data-node-id="${escapeXml(n.id)}" data-diagram-export="true"${opacityAttr}><clipPath id="${clipId}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14"/></clipPath><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="${dgFill}" stroke="${dgStroke}" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${x + 12}" y="${y + 21}" font-size="12" font-weight="600" fill="#475569">${escapeXml(n.data.title || n.data.label || 'Diagram')}</text><g clip-path="url(#${clipId})"><g transform="translate(${x + vx}, ${y + headerH + vy}) scale(${vz})"><defs>${innerMarkerDefs}</defs><g data-diagram-edges="true">${inner.edgeSvgs.join('')}</g><g data-diagram-nodes="true">${inner.nodeSvgs.join('')}</g></g></g></g>`;
    }

    if (n.type === 'mindmap' && n.data.mindmap) {
      const renderMindMapDocSvg = (
        doc: MindMapDocument,
        ox: number,
        oy: number,
        mw: number,
        mh: number,
        clipId: string,
        boxTitle: string,
        boxBg?: string,
        boxBorder?: string
      ): string => {
        const headerH = 32;
        const innerBg = boxBg && boxBg !== 'transparent' ? boxBg : 'none';
        const innerBorder = boxBorder && boxBorder !== 'transparent' ? boxBorder : 'none';
        const vx = doc.viewport?.x ?? 0;
        const vy = doc.viewport?.y ?? 0;
        const vz = doc.viewport?.zoom ?? 1;

        const boundariesMarkup = (doc.boundaries || [])
          .map((b) => {
            const bb = computeMindMapBoundaryBounds(doc, b);
            if (!bb) return '';
            const bFill = b.style?.backgroundColor && b.style.backgroundColor !== 'transparent' ? b.style.backgroundColor : 'none';
            const bStroke = b.style?.borderColor || '#6366f1';
            const titleEl = b.title
              ? `<text x="${bb.x + 10}" y="${bb.y + 18}" fill="${bStroke}" font-size="11" font-weight="600">${escapeXml(b.title)}</text>`
              : '';
            return `<rect x="${bb.x}" y="${bb.y}" width="${bb.width}" height="${bb.height}" rx="12" fill="${bFill}" stroke="${bStroke}" stroke-width="1.5" stroke-dasharray="6 4"/>${titleEl}`;
          })
          .join('');

        const summariesMarkup = (doc.summaries || [])
          .map((s) => {
            const sb = computeMindMapSummaryBounds(doc, s);
            if (!sb) return '';
            const stroke = s.style?.borderColor || '#7c3aed';
            return `<path d="${sb.bracketPathD}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round"/>`;
          })
          .join('');

        const edgeLookup = new Map<string, NeuroNode>();
        for (const inNode of doc.nodes || []) {
          if (!inNode.hidden) edgeLookup.set(inNode.id, inNode);
        }
        for (const b of doc.boundaries || []) {
          const bb = computeMindMapBoundaryBounds(doc, b);
          if (bb) {
            edgeLookup.set(b.id, {
              id: b.id,
              type: 'frame',
              position: { x: bb.x, y: bb.y },
              width: bb.width,
              height: bb.height,
              data: { label: b.title || 'Boundary' },
            });
          }
        }

        const edgesMarkup = (doc.edges || [])
          .map((edge) => {
            const srcNode = edgeLookup.get(edge.source);
            const tgtNode = edgeLookup.get(edge.target);
            if (!srcNode || !tgtNode) return '';
            const isConnector = edge.data?.edgeKind === 'connector';
            const routing = edge.data?.routingType || (isConnector ? 'smoothstep' : 'bezier');
            const geom = buildMindMapEdgePath(srcNode, tgtNode, routing);
            const stroke = edge.data?.color || (isConnector ? '#64748b' : '#4f46e5');
            const markerAttr =
              isConnector && edge.data?.arrowEnd !== false
                ? ` marker-end="url(#${getMarkerId(stroke)})"`
                : '';
            const dashAttr = isConnector
              ? edge.data?.lineStyle === 'solid'
                ? ''
                : ' stroke-dasharray="6 4"'
              : '';
            const edgeLabel = edge.data?.label || edge.label;
            const labelEl = edgeLabel
              ? `<text x="${geom.labelX.toFixed(1)}" y="${(geom.labelY - 6).toFixed(1)}" fill="${stroke}" font-size="11" text-anchor="middle">${escapeXml(edgeLabel)}</text>`
              : '';
            return `<path d="${geom.pathD}" fill="none" stroke="${stroke}" stroke-width="${isConnector ? 1.8 : 2.2}" stroke-linecap="round"${dashAttr}${markerAttr}/>${labelEl}`;
          })
          .join('');

        const innerNodesMarkup = (doc.nodes || [])
          .filter((inNode) => !inNode.hidden)
          .map((inNode) => {
            const iw =
              inNode.width ??
              inNode.measured?.width ??
              (inNode.type === 'diagram' ? 300 : inNode.type === 'image' ? 220 : 156);
            const ih =
              inNode.height ??
              inNode.measured?.height ??
              (inNode.type === 'diagram' ? 220 : inNode.type === 'image' ? 160 : 48);
            if (inNode.type === 'mindmap' && inNode.data.mindmap) {
              return renderMindMapDocSvg(
                inNode.data.mindmap,
                inNode.position.x,
                inNode.position.y,
                iw,
                ih,
                `${clipId}-${escapeXml(inNode.id)}`,
                inNode.data.title || inNode.data.label || 'Nested MindMap',
                inNode.data.backgroundColor,
                inNode.data.borderColor
              );
            }
            if (inNode.type === 'image') {
              if (inNode.data.src) {
                return `<image href="${escapeXml(inNode.data.src)}" x="${inNode.position.x}" y="${inNode.position.y}" width="${iw}" height="${ih}" preserveAspectRatio="xMidYMid meet"/>`;
              }
              return `<g><rect x="${inNode.position.x}" y="${inNode.position.y}" width="${iw}" height="${ih}" rx="8" fill="#e2e8f0" stroke="#94a3b8" stroke-dasharray="4 3"/><text x="${inNode.position.x + iw / 2}" y="${inNode.position.y + ih / 2 + 4}" text-anchor="middle" font-size="11" fill="#475569">${escapeXml(inNode.data.fileName || inNode.data.label || 'Image')}</text></g>`;
            }
            const ibg = inNode.data.backgroundColor && inNode.data.backgroundColor !== 'transparent' ? inNode.data.backgroundColor : 'none';
            const ibdr = inNode.data.borderColor && inNode.data.borderColor !== 'transparent' ? inNode.data.borderColor : 'none';
            const itxt = inNode.data.color || '#0f172a';
            const iFontSize = inNode.data.fontSize ?? 12;
            const iAlign = inNode.data.textAlign ?? 'center';
            if (inNode.type === 'diagram') {
              const cardFill = ibg === 'none' ? '#ffffff' : ibg;
              const cardStroke = ibdr === 'none' ? '#cbd5e1' : ibdr;
              return `<g><rect x="${inNode.position.x}" y="${inNode.position.y}" width="${iw}" height="${ih}" rx="10" fill="${cardFill}" stroke="${cardStroke}" stroke-width="1.5"/><text x="${inNode.position.x + 12}" y="${inNode.position.y + 20}" font-size="11" font-weight="600" fill="#4f46e5">${escapeXml(inNode.data.title || inNode.data.label || 'Nested Diagram')}</text><text x="${inNode.position.x + iw / 2}" y="${inNode.position.y + ih / 2 + 6}" text-anchor="middle" font-size="11" fill="#64748b">${escapeXml(inNode.data.diagramKind || 'mermaid')}</text></g>`;
            }
            if (inNode.type === 'text') {
              const bgBox = ibg !== 'none' || ibdr !== 'none'
                ? `<rect x="${inNode.position.x}" y="${inNode.position.y}" width="${iw}" height="${ih}" rx="8" fill="${ibg}" stroke="${ibdr}" stroke-width="${inNode.data.borderWidth ?? 1}"/>`
                : '';
              const textEl = renderSvgMultiLineText(
                inNode.data.label || '',
                inNode.position.x + iw / 2,
                inNode.position.y + ih / 2,
                Math.max(40, iw - 16),
                iFontSize,
                itxt,
                iAlign,
                inNode.position.x,
                iw
              );
              return `<g>${bgBox}${textEl}</g>`;
            }
            const shapeSvg = renderShapeSvgGeometry(
              inNode.position.x,
              inNode.position.y,
              iw,
              ih,
              inNode.data.shapeType,
              ibg,
              ibdr,
              inNode.data.borderWidth ?? 1.5
            );
            const labelSvg = renderSvgMultiLineText(
              inNode.data.label || '',
              inNode.position.x + iw / 2,
              inNode.position.y + ih / 2,
              Math.max(40, iw - 16),
              iFontSize,
              itxt,
              iAlign,
              inNode.position.x,
              iw
            );
            return `<g>${shapeSvg}${labelSvg}</g>`;
          })
          .join('');

        return `<g><clipPath id="${clipId}"><rect x="${ox}" y="${oy}" width="${mw}" height="${mh}" rx="14"/></clipPath><rect x="${ox}" y="${oy}" width="${mw}" height="${mh}" rx="14" fill="${innerBg}" stroke="${innerBorder}" stroke-width="1.5"/><text x="${ox + 12}" y="${oy + 21}" font-size="12" font-weight="600" fill="#475569">${escapeXml(boxTitle)}</text><g clip-path="url(#${clipId})"><g transform="translate(${ox + vx}, ${oy + headerH + vy}) scale(${vz})">${boundariesMarkup}${summariesMarkup}${edgesMarkup}${innerNodesMarkup}</g></g></g>`;
      };

      const safeClipId = `mm-clip-${escapeXml(n.id).replace(/[^A-Za-z0-9_-]/g, '_')}`;
      return `<g data-node-id="${escapeXml(n.id)}"${opacityAttr}>${renderMindMapDocSvg(
        n.data.mindmap,
        x,
        y,
        w,
        h,
        safeClipId,
        n.data.title || n.data.label || 'Untitled',
        n.data.backgroundColor,
        n.data.borderColor
      )}</g>`;
    }

    if (n.type === 'line') {
      const lineStroke = n.data.borderColor ?? n.data.style?.borderColor ?? stroke;
      const lineStrokeWidth = n.data.borderWidth ?? n.data.style?.borderWidth ?? 2;
      const rotation = n.data.rotation ?? n.data.style?.rotation ?? 0;
      const borderStyle = n.data.borderStyle ?? n.data.style?.borderStyle;
      const dash =
        borderStyle === 'dashed'
          ? ' stroke-dasharray="6 4"'
          : borderStyle === 'dotted'
          ? ' stroke-dasharray="2 3"'
          : '';
      const arrowSize = n.data.arrowSize ?? n.data.style?.arrowSize ?? 10;
      const arrowStart = Boolean(n.data.arrowStart ?? n.data.style?.arrowStart);
      const arrowEnd = Boolean(n.data.arrowEnd ?? n.data.style?.arrowEnd);
      const cy = y + h / 2;
      const x1 = x + (arrowStart ? Math.max(2, arrowSize * 0.4) : 1);
      const x2 = x + w - (arrowEnd ? Math.max(2, arrowSize * 0.4) : 1);
      const safeLineId = escapeXml(n.id).replace(/[^A-Za-z0-9_-]/g, '_');
      const lineMarkerId = `line-arrow-${safeLineId}`;
      const lineMarkerDef =
        arrowStart || arrowEnd
          ? `<defs><marker id="${lineMarkerId}" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="${arrowSize}" markerHeight="${arrowSize}" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M 2 2 L 10 6 L 2 10 z" fill="${escapeXml(lineStroke)}"/></marker></defs>`
          : '';
      const markerStartAttr = arrowStart ? ` marker-start="url(#${lineMarkerId})"` : '';
      const markerEndAttr = arrowEnd ? ` marker-end="url(#${lineMarkerId})"` : '';
      const transform = rotation ? ` transform="rotate(${rotation} ${x + w / 2} ${cy})"` : '';
      return `<g data-node-id="${escapeXml(n.id)}"${opacityAttr}${transform}>${lineMarkerDef}<line x1="${x1}" y1="${cy}" x2="${x2}" y2="${cy}" stroke="${escapeXml(lineStroke)}" stroke-width="${lineStrokeWidth}" stroke-linecap="round"${dash}${markerStartAttr}${markerEndAttr}/></g>`;
    }

    const fontSize = n.data.fontSize ?? n.data.style?.fontSize ?? 13;
    const textAlign = n.data.textAlign ?? n.data.style?.textAlign ?? 'center';
    const strokeWidthAttr = isText ? 0 : (n.data.borderWidth ?? 1.5);
    const textY = isFrame ? y + 20 : y + h / 2;
    const maxTextWidth = Math.max(40, w - 20);

    const shapeMarkup = isText || isFrame
      ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidthAttr}" rx="8"/>`
      : renderShapeSvgGeometry(x, y, w, h, n.data.shapeType, fill, stroke, strokeWidthAttr, n.data);

    const textMarkup = renderSvgMultiLineText(
      rawLabel,
      x + w / 2,
      textY,
      maxTextWidth,
      fontSize,
      textColor,
      textAlign,
      x,
      w
    );

    return `<g data-node-id="${escapeXml(n.id)}"${opacityAttr}>${shapeMarkup}${textMarkup}</g>`;
  });

  return { minX, minY, viewWidth, viewHeight, edgeSvgs, nodeSvgs, markerColors };
}

export function exportCanvasAsSvg(
  pageOrSource?: Page | Partial<ProjectState>,
  includeMetadata: boolean = true
): string {
  const state = getStoreStateFallback();

  let nodes: NeuroNode[] = [];
  let edges: NeuroEdge[] = [];
  let nodeMapRecord: Record<string, NeuroNode> = {};

  if (pageOrSource && 'id' in pageOrSource && ('nodeIds' in pageOrSource || 'nodes' in pageOrSource)) {
    const page = pageOrSource as Page;
    if (page.nodes && Object.keys(page.nodes).length > 0) {
      nodeMapRecord = page.nodes;
      nodes = Object.values(page.nodes);
    } else if (Array.isArray(page.nodeIds)) {
      for (const nid of page.nodeIds) {
        const n = state.nodes?.[nid];
        if (n) {
          nodeMapRecord[nid] = n;
          nodes.push(n);
        }
      }
    }

    if (page.edges && Object.keys(page.edges).length > 0) {
      edges = Object.values(page.edges);
    } else if (Array.isArray(page.edgeIds)) {
      edges = page.edgeIds
        .map((eid) => state.edges?.[eid])
        .filter((e): e is NeuroEdge => Boolean(e));
    }
  } else {
    const activePage = state.pages?.[state.activePageId || ''];
    if (activePage) {
      for (const nid of activePage.nodeIds || []) {
        const n = state.nodes?.[nid];
        if (n) {
          nodeMapRecord[nid] = n;
          nodes.push(n);
        }
      }
      edges = (activePage.edgeIds || [])
        .map((eid) => state.edges?.[eid])
        .filter((e): e is NeuroEdge => Boolean(e));
    }
  }

  // Compute line jumps for edges when page-level lineJump is enabled
  const resolvedPage =
    pageOrSource && 'id' in pageOrSource
      ? (pageOrSource as Page)
      : state.pages?.[state.activePageId || ''];
  const pageLineJump = resolvedPage?.lineJump ?? true;

  const { minX, minY, viewWidth, viewHeight, edgeSvgs, nodeSvgs, markerColors } =
    renderGraphSvgBody(nodes, edges, nodeMapRecord, pageLineJump);

  const markerDefs = Array.from(markerColors.entries())
    .map(
      ([id, color]) =>
        `<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${color}"/></marker>`
    )
    .join('');
  const defs = `<defs>${markerDefs}</defs>`;
  const bgColor = state.themeMode === 'dark' ? '#0f172a' : '#f8fafc';
  const bgRect = `<rect x="${minX}" y="${minY}" width="${viewWidth}" height="${viewHeight}" fill="${bgColor}"/>`;

  const baseSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${viewWidth} ${viewHeight}" width="${viewWidth}" height="${viewHeight}">${defs}${bgRect}<g id="edges">${edgeSvgs.join('')}</g><g id="nodes">${nodeSvgs.join('')}</g></svg>`;

  if (!includeMetadata) {
    return baseSvg;
  }

  const jsonPayload = exportProjectAsJson();
  const compressedBase64 = compressPayload(jsonPayload);
  return embedPayloadInSvg(baseSvg, compressedBase64);
}

export const exportSvg = exportCanvasAsSvg;

// ============================================================================
// 5. PNG Export with Embedded Pako Zlib Metadata
// ============================================================================

/**
 * Synchronously generates a PNG with embedded pako compressed metadata.
 * Ideal for fast programmatic export or headless E2E environments.
 */
export function exportPngWithPako(
  source?: Partial<ProjectState> | Partial<SerializedProjectPayload> | Partial<ProjectRecord>,
  basePngDataUrl?: string
): PngExportResult {
  const jsonStr = exportProjectAsJson(source);
  const compressedPayload = deflateToBytes(jsonStr);
  const base64Payload = compressPayload(jsonStr);

  const rawPngUrl =
    basePngDataUrl || `data:image/png;base64,${FALLBACK_1X1_PNG_BASE64}`;

  const embeddedDataUrl = embedPayloadInPngDataUrl(rawPngUrl, base64Payload);

  return {
    dataUrl: embeddedDataUrl,
    compressedPayload,
    base64Payload,
  };
}

async function rasterizeSvgToPngDataUrl(svgString: string): Promise<string | undefined> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return undefined;
  }
  const widthMatch = svgString.match(/\bwidth="(\d+)"/);
  const heightMatch = svgString.match(/\bheight="(\d+)"/);
  const width = widthMatch ? Math.max(400, Number(widthMatch[1])) : 1200;
  const height = heightMatch ? Math.max(300, Number(heightMatch[1])) : 800;
  const scale = 2;

  return new Promise((resolve) => {
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width * scale;
        canvas.height = height * scale;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(undefined);
          return;
        }
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/png');
        URL.revokeObjectURL(url);
        resolve(dataUrl);
      } catch {
        URL.revokeObjectURL(url);
        resolve(undefined);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(undefined);
    };
    img.src = url;
  });
}

/**
 * Renders the active canvas to a high-DPI PNG (via WYSIWYG SVG rasterization, with DOM fallback).
 * By default exports a pure PNG image; when `options.embedProject` is true, embeds the compressed
 * project JSON into a PNG `tEXt` metadata chunk.
 */
export async function exportCanvasAsPngWithMetadata(
  canvasElement?: HTMLElement | null,
  source?: Partial<ProjectState> | Partial<SerializedProjectPayload> | Partial<ProjectRecord>,
  options?: { embedProject?: boolean; page?: Page }
): Promise<PngExportResult> {
  let capturedDataUrl: string | undefined;

  if (typeof document !== 'undefined') {
    const svgString = exportCanvasAsSvg(options?.page, false);
    capturedDataUrl = await rasterizeSvgToPngDataUrl(svgString);
  }

  if (!capturedDataUrl && canvasElement && typeof window !== 'undefined') {
    try {
      const htmlToImageSpecifier = 'html-to-image';
      const mod = (await import(/* @vite-ignore */ htmlToImageSpecifier)) as {
        toPng: (el: HTMLElement, opts?: Record<string, unknown>) => Promise<string>;
      };
      capturedDataUrl = await mod.toPng(canvasElement, {
        cacheBust: true,
        pixelRatio: 2,
      });
    } catch {
      capturedDataUrl = undefined;
    }
  }

  if (!options?.embedProject) {
    return {
      dataUrl: capturedDataUrl || `data:image/png;base64,${FALLBACK_1X1_PNG_BASE64}`,
      compressedPayload: new Uint8Array(0),
      base64Payload: '',
    };
  }

  return exportPngWithPako(source, capturedDataUrl);
}

// ============================================================================
// 6. JSON-Only Project File Importer (.neuro.json)
// ============================================================================

/**
 * Parses and validates a `.neuro.json` project file or JSON string.
 * PNG and SVG project-restoration imports are intentionally not supported (ADR-0003).
 */
export async function importProjectFromFile(
  input: File | Blob | string
): Promise<UnifiedExportPayload> {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (
      trimmed.startsWith('<svg') ||
      trimmed.includes('<svg') ||
      trimmed.startsWith('data:image/png')
    ) {
      throw new Error(
        'PNG and SVG project import is not supported. Please import a .neuro.json file.'
      );
    }
    return importProjectFromJson(trimmed);
  }

  const fileName = 'name' in input ? input.name.toLowerCase() : '';
  const mimeType = input.type.toLowerCase();

  if (
    fileName.endsWith('.png') ||
    fileName.endsWith('.svg') ||
    mimeType === 'image/png' ||
    mimeType === 'image/svg+xml'
  ) {
    throw new Error(
      'PNG and SVG project import is not supported. Please import a .neuro.json file.'
    );
  }

  const textContent = await input.text();
  return importProjectFromJson(textContent);
}

// ============================================================================
// 7. Browser File Download Helpers
// ============================================================================

export function downloadTextFile(
  content: string,
  filename: string,
  mimeType: string = 'application/json;charset=utf-8'
): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  if (typeof document === 'undefined') return;
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
