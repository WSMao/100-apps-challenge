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
import type {
  Project,
  Board,
  Page,
  NeuroNode,
  NeuroEdge,
  FlowDirection,
  SerializedAsset,
  SerializedProjectPayload,
} from '../types/index.ts';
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
    const aid = node?.data?.assetId;
    if (typeof aid === 'string' && aid) {
      referencedAssetIds.add(aid);
    }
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
  strokeWidth: number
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

  // Compute line jumps for edges when page-level lineJump is enabled
  const resolvedPage =
    pageOrSource && 'id' in pageOrSource
      ? (pageOrSource as Page)
      : state.pages?.[state.activePageId || ''];
  const pageLineJump = resolvedPage?.lineJump ?? true;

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
      const sourceSide = handleToSide(e.sourceHandle, 'bottom');
      const targetSide = handleToSide(e.targetHandle, 'top');
      const p1 = getNodeEndpoint(src, e.sourceHandle ?? sourceSide);
      const p2 = getNodeEndpoint(tgt, e.targetHandle ?? targetSide);
      const rawRouting = e.data?.routingType || 'smoothstep';
      const routingType = (rawRouting as string) === 'jump' ? 'straight' : rawRouting;
      const pts = sampleEdgePolyline({ p1, p2, sourceSide, targetSide, routingType });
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

    let d: string;
    if (jumpArcs.size > 0) {
      d = buildPolylineJumpSvgPath(pts, jumpArcs);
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
        borderRadius: 8,
      });
    }

    const pathEl = `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${strokeDash}${markerEndAttr}${markerStartAttr}/>`;

    const edgeLabel = e.data?.label || e.label;
    if (edgeLabel) {
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      return `${pathEl}<text x="${mx.toFixed(1)}" y="${(my - 8).toFixed(1)}" fill="#475569" font-family="Inter, system-ui, sans-serif" font-size="11" text-anchor="middle">${escapeXml(edgeLabel)}</text>`;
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

    if (n.type === 'image' && n.data.src) {
      return `<g data-node-id="${escapeXml(n.id)}"${opacityAttr}><image href="${escapeXml(n.data.src)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/></g>`;
    }

    const fontSize = n.data.fontSize ?? n.data.style?.fontSize ?? 13;
    const textAlign = n.data.textAlign ?? n.data.style?.textAlign ?? 'center';
    const strokeWidthAttr = isText ? 0 : (n.data.borderWidth ?? 1.5);
    const textY = isFrame ? y + 20 : y + h / 2;
    const maxTextWidth = Math.max(40, w - 20);

    const shapeMarkup = isText || isFrame
      ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidthAttr}" rx="8"/>`
      : renderShapeSvgGeometry(x, y, w, h, n.data.shapeType, fill, stroke, strokeWidthAttr);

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
