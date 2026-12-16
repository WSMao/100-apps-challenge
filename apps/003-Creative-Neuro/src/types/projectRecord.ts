/**
 * A project as stored (one record per project) and the one normalization for project data (#130), used both when a project is loaded from storage
 * (`validateAndSanitizeProjectRecord`) and when it is put into the store directly (`setProject`,
 * e.g. Import). Lenient: missing fields get defaults. Never modifies its input. Domain-level, so the
 * storage layer and the store both depend on it rather than on each other (#177).
 */

import type { Board, NeuroEdge, NeuroNode, Page, Project, ProjectLocation } from './index.ts';
import { normalizeProjectLocation } from './index.ts';
import { isTemporaryNodeId } from '../utils/temporaryNodes.ts';

/** What can be edited about a project besides its content: its name and description (#173, #175). */
export interface ProjectDetails {
  name?: string;
  description?: string;
}

export interface ProjectRecord extends Omit<Project, 'boards' | 'pages'> {
  boards: Record<string, Board>;
  pages: Record<string, Page>;
  nodes: Record<string, NeuroNode>;
  edges: Record<string, NeuroEdge>;
  location?: ProjectLocation;
}

const isDictionary = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const dictionary = <T>(value: unknown): Record<string, T> =>
  isDictionary(value) ? (value as Record<string, T>) : {};

const stringIds = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];

/**
 * Early builds named the seed project "Creative-Neuro …"; it is called "Demo" now. Only that old
 * name is migrated: the Demo draft can be renamed like any draft (#175).
 */
function projectName(raw: Partial<ProjectRecord>): string {
  const name = typeof raw.name === 'string' ? raw.name : 'Untitled Project';
  return name.startsWith('Creative-Neuro') ? 'Demo' : name;
}

const OPAQUE_TEXT_BACKGROUNDS = new Set(['#ffffff', '#f8fafc', 'white']);

/**
 * Text nodes are transparent, and their lock lives in `locked` (old builds used
 * `layoutMode: 'fixed'`). Returns the same object when nothing needs changing.
 */
function normalizeTextNode(node: NeuroNode): NeuroNode {
  const data = (node.data ?? { label: '', locked: false }) as NeuroNode['data'] & { layoutMode?: string };
  const legacyLayoutMode = (node as { layoutMode?: string }).layoutMode ?? data.layoutMode;
  const locked = node.locked ?? legacyLayoutMode === 'fixed';
  const opaque =
    !data.backgroundColor || OPAQUE_TEXT_BACKGROUNDS.has(data.backgroundColor) || node.id === 'mm-note';

  if (node.locked === locked && data.locked === locked && !opaque && node.data) return node;
  return {
    ...node,
    locked,
    data: {
      ...data,
      locked,
      ...(opaque ? { backgroundColor: 'transparent', borderColor: 'transparent', borderWidth: 0 } : {}),
    },
  };
}

function normalizeNodes(nodes: Record<string, NeuroNode>): Record<string, NeuroNode> {
  let changed = false;
  const result: Record<string, NeuroNode> = {};
  // A leftover temporary preview node (#310) from a closed tab is dropped here, on every load.
  for (const [id, node] of Object.entries(nodes)) {
    if (isTemporaryNodeId(id)) {
      changed = true;
      continue;
    }
    const next = node && node.type === 'text' ? normalizeTextNode(node) : node;
    changed ||= next !== node;
    result[id] = next;
  }
  return changed ? result : nodes;
}

export function normalizeProjectRecord(raw: Partial<ProjectRecord>): ProjectRecord {
  const pages = dictionary<Page>(raw.pages);
  const boards = dictionary<Board>(raw.boards);
  const pageIds = stringIds(raw.pageIds);
  const boardIds = stringIds(raw.boardIds);
  const resolvedPageIds = pageIds.length > 0 ? pageIds : Object.keys(pages);
  const resolvedBoardIds = boardIds.length > 0 ? boardIds : Object.keys(boards);

  const activePageId =
    raw.activePageId && pages[raw.activePageId] ? raw.activePageId : resolvedPageIds[0] || 'page-1';

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `proj-${Date.now()}`,
    name: projectName(raw),
    description: typeof raw.description === 'string' ? raw.description : '',
    version: typeof raw.version === 'string' ? raw.version : '1.0.0',
    activePageId,
    pageIds: resolvedPageIds,
    activeBoardId:
      typeof raw.activeBoardId === 'string' && raw.activeBoardId
        ? raw.activeBoardId
        : resolvedBoardIds[0] || 'board-1',
    boardIds: resolvedBoardIds.length > 0 ? resolvedBoardIds : ['board-1'],
    boards,
    pages,
    nodes: normalizeNodes(dictionary<NeuroNode>(raw.nodes)),
    edges: dictionary<NeuroEdge>(raw.edges),
    location: normalizeProjectLocation(raw.location),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
  };
}

/** A record that can be repaired: an id and at least one page. */
export function isRepairableProjectRecord(record: unknown): record is Partial<ProjectRecord> {
  if (!isDictionary(record)) return false;
  const r = record as Partial<ProjectRecord>;
  return typeof r.id === 'string' && Boolean(r.id) && isDictionary(r.pages) && Object.keys(r.pages).length > 0;
}
