/**
 * Creative-Neuro Page Graph Cloning & Clipboard Serialization Utilities
 * Path: src/utils/pageClipboard.ts
 */

import type { Page, NeuroNode, NeuroEdge, SerializedAsset } from '../types/index.ts';
import {
  CreativeNeuroDB,
  db,
  getAsset,
  saveAsset,
  assetToDataUrl,
  dataUrlToBlob,
} from '../db/index.ts';
import { messages } from '../i18n/index.ts';

export const PAGE_CLIPBOARD_KIND = 'creative-neuro/page' as const;

export interface PageClipboardPayload {
  kind: typeof PAGE_CLIPBOARD_KIND;
  version: 1;
  page: Page;
  nodes: Record<string, NeuroNode>;
  edges: Record<string, NeuroEdge>;
  assets?: Record<string, SerializedAsset>;
  copiedAt: number;
}

function generateUniqueId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Objects held inside a node: the nodes of a MindMap and of a Diagram's own document. */
function innerNodesOf(node: NeuroNode): NeuroNode[] {
  const inner: NeuroNode[] = [];
  const mindmapNodes = node?.data?.mindmap?.nodes;
  if (Array.isArray(mindmapNodes)) inner.push(...mindmapNodes);
  const diagramNodes = node?.data?.diagram?.nodes;
  if (Array.isArray(diagramNodes)) inner.push(...diagramNodes);
  return inner;
}

/** Every image asset a node uses, including images inside its MindMap or Diagram (#128). */
export function collectAssetIdsFromNode(node: NeuroNode, targetSet: Set<string>): void {
  const aid = node?.data?.assetId;
  if (typeof aid === 'string' && aid) {
    targetSet.add(aid);
  }
  // The undecided new image of an Image (#288) is project data too.
  const pendingId = node?.data?.pendingImage?.assetId;
  if (typeof pendingId === 'string' && pendingId) targetSet.add(pendingId);
  for (const inner of innerNodesOf(node)) {
    collectAssetIdsFromNode(inner, targetSet);
  }
}

export function remapNodeAssetIds(node: NeuroNode, assetIdMap: Map<string, string>): NeuroNode {
  const aid = node?.data?.assetId;
  if (typeof aid === 'string' && assetIdMap.has(aid)) {
    node.data.assetId = assetIdMap.get(aid);
  }
  const pendingId = node?.data?.pendingImage?.assetId;
  if (typeof pendingId === 'string' && assetIdMap.has(pendingId)) {
    node.data.pendingImage = { ...node.data.pendingImage!, assetId: assetIdMap.get(pendingId)! };
  }
  for (const inner of innerNodesOf(node)) {
    remapNodeAssetIds(inner, assetIdMap);
  }
  return node;
}

export interface ClonePageGraphOptions {
  sourcePage: Page;
  sourceNodes: NeuroNode[];
  sourceEdges: NeuroEdge[];
  targetProjectId: string;
  targetBoardId: string;
  titleOverride?: string;
  assetIdMap?: Map<string, string>;
}

export interface ClonedPageGraph {
  page: Page;
  nodes: Record<string, NeuroNode>;
  edges: Record<string, NeuroEdge>;
}

/**
 * Deep-clones a Page and its owned nodes/edges with fresh IDs,
 * remapping `parentId`, `groupId`, `assetId`, and edge endpoints (`source`/`target`).
 */
export function clonePageGraph(options: ClonePageGraphOptions): ClonedPageGraph {
  const {
    sourcePage,
    sourceNodes,
    sourceEdges,
    targetProjectId,
    targetBoardId,
    titleOverride,
    assetIdMap,
  } = options;

  const now = Date.now();
  const newPageId = generateUniqueId('page');

  const nodeIdMap = new Map<string, string>();
  const groupIdMap = new Map<string, string>();

  for (const node of sourceNodes) {
    nodeIdMap.set(node.id, generateUniqueId('node'));
    if (node.data?.groupId && !groupIdMap.has(node.data.groupId)) {
      groupIdMap.set(node.data.groupId, generateUniqueId('group'));
    }
  }

  const clonedNodes: Record<string, NeuroNode> = {};
  const newNodeIds: string[] = [];

  for (const rawNode of sourceNodes) {
    const newNodeId = nodeIdMap.get(rawNode.id)!;
    const cloned: NeuroNode = structuredClone(rawNode);
    cloned.id = newNodeId;

    if (cloned.parentId && nodeIdMap.has(cloned.parentId)) {
      cloned.parentId = nodeIdMap.get(cloned.parentId);
    } else if (cloned.parentId) {
      delete cloned.parentId;
      delete cloned.extent;
    }

    if (cloned.data?.groupId && groupIdMap.has(cloned.data.groupId)) {
      cloned.data.groupId = groupIdMap.get(cloned.data.groupId);
    }

    if (assetIdMap && assetIdMap.size > 0) {
      remapNodeAssetIds(cloned, assetIdMap);
    }

    clonedNodes[newNodeId] = cloned;
    newNodeIds.push(newNodeId);
  }

  const clonedEdges: Record<string, NeuroEdge> = {};
  const newEdgeIds: string[] = [];

  for (const rawEdge of sourceEdges) {
    const mappedSource = nodeIdMap.get(rawEdge.source);
    const mappedTarget = nodeIdMap.get(rawEdge.target);
    if (!mappedSource || !mappedTarget) continue;

    const newEdgeId = generateUniqueId('edge');
    const clonedEdge: NeuroEdge = structuredClone(rawEdge);
    clonedEdge.id = newEdgeId;
    clonedEdge.source = mappedSource;
    clonedEdge.target = mappedTarget;

    clonedEdges[newEdgeId] = clonedEdge;
    newEdgeIds.push(newEdgeId);
  }

  const baseTitle = sourcePage.title || sourcePage.name || messages().pages.untitled;
  const nextTitle = titleOverride ?? baseTitle;

  const clonedPage: Page = {
    ...structuredClone(sourcePage),
    id: newPageId,
    projectId: targetProjectId,
    boardId: targetBoardId,
    title: nextTitle,
    name: nextTitle,
    hidden: false,
    nodeIds: newNodeIds,
    edgeIds: newEdgeIds,
    createdAt: now,
    updatedAt: now,
  };

  return {
    page: clonedPage,
    nodes: clonedNodes,
    edges: clonedEdges,
  };
}

/**
 * Serializes a single Page (its metadata, nodes, edges, and referenced IndexedDB assets)
 * into a JSON string suitable for the system clipboard.
 */
export async function serializePageForClipboard(
  pageId: string,
  state: {
    project: { id: string };
    pages: Record<string, Page>;
    nodes: Record<string, NeuroNode>;
    edges: Record<string, NeuroEdge>;
  },
  database: CreativeNeuroDB = db
): Promise<string | null> {
  const page = state.pages[pageId];
  if (!page) return null;

  const pageNodes: Record<string, NeuroNode> = {};
  const referencedAssetIds = new Set<string>();
  for (const nid of page.nodeIds) {
    const node = state.nodes[nid];
    if (node) {
      pageNodes[nid] = structuredClone(node);
      collectAssetIdsFromNode(node, referencedAssetIds);
    }
  }

  const pageEdges: Record<string, NeuroEdge> = {};
  for (const eid of page.edgeIds) {
    const edge = state.edges[eid];
    if (edge) {
      pageEdges[eid] = structuredClone(edge);
    }
  }

  const embeddedAssets: Record<string, SerializedAsset> = {};
  for (const assetId of referencedAssetIds) {
    const record = await getAsset(assetId, state.project.id, database);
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

  const payload: PageClipboardPayload = {
    kind: PAGE_CLIPBOARD_KIND,
    version: 1,
    page: structuredClone(page),
    nodes: pageNodes,
    edges: pageEdges,
    ...(Object.keys(embeddedAssets).length > 0 ? { assets: embeddedAssets } : {}),
    copiedAt: Date.now(),
  };

  return JSON.stringify(payload);
}

/**
 * Parses and validates a clipboard string as a Creative-Neuro Page payload.
 */
export function parsePageClipboardPayload(rawText: string): PageClipboardPayload | null {
  if (!rawText || typeof rawText !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const candidate = parsed as Partial<PageClipboardPayload>;
  if (
    candidate.kind !== PAGE_CLIPBOARD_KIND ||
    !candidate.page ||
    typeof candidate.page !== 'object' ||
    !candidate.nodes ||
    typeof candidate.nodes !== 'object' ||
    !candidate.edges ||
    typeof candidate.edges !== 'object'
  ) {
    return null;
  }

  return candidate as PageClipboardPayload;
}

/**
 * Restores serialized assets from a clipboard Page payload into IndexedDB under `targetProjectId`,
 * returning a mapping from old asset IDs to fresh asset IDs.
 */
export async function restorePageAssets(
  assets: Record<string, SerializedAsset> | undefined,
  targetProjectId: string,
  database: CreativeNeuroDB = db
): Promise<Map<string, string>> {
  const assetIdMap = new Map<string, string>();
  if (!assets || typeof assets !== 'object') return assetIdMap;

  for (const [oldId, asset] of Object.entries(assets)) {
    if (!asset || typeof asset.dataUrl !== 'string') continue;
    const newAssetId = generateUniqueId('asset');
    const { blob, mimeType } = dataUrlToBlob(asset.dataUrl);
    await saveAsset(
      {
        id: newAssetId,
        projectId: targetProjectId,
        mimeType: asset.mimeType || mimeType,
        blob,
        dataUrl: asset.dataUrl,
        fileName: asset.fileName,
        width: asset.width,
        height: asset.height,
        createdAt: asset.createdAt || Date.now(),
      },
      database
    );
    assetIdMap.set(oldId, newAssetId);
  }

  return assetIdMap;
}
