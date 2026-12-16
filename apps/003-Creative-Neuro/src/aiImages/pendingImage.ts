/**
 * The "pending new image" of an `Image` (spec #252, #288). UI-free; regenerate (#288), edit with AI (#289),
 * the chat's edit tool (#290) and Images inside a Diagram or MindMap (#291) all go through here.
 * Path: src/aiImages/pendingImage.ts
 *
 * An `Image` can carry one undecided new image as `data.pendingImage` (a second Asset). The Image itself
 * stays as it was until the user chooses the new one:
 * - `setPendingImage`: attaches (or replaces) the pending image.
 * - `chooseNewImage`: the pending image replaces the Image's picture; its top-left corner, width and caption
 *   stay, its height follows the new picture's shape.
 * - `discardPendingImage`: drops the pending image.
 * Each is ONE Undo step and refuses a locked Image (ADR-0001). They work on the Page and, with the matching
 * `ImageScope`, on Images inside a Diagram or a MindMap.
 */
import { lockedMessage } from './imageOutcome.ts';
import type { NeuroNode, NeuroNodeData, PendingImage } from '../types/index.ts';
import type { CanvasToolStore } from '../canvasTools/index.ts';
import { findLockReason, type LockScope } from '../canvasTools/lock.ts';
import { resolveDiagramByPath } from '../engine/diagram/diagramDocumentEngine.ts';
import { resolveMindMapByPath } from '../engine/mindmap/mindmapDocumentEngine.ts';

/** Where an Image lives: on the Page, or inside the Diagram / MindMap addressed by `path` (host ids, outermost first). */
export type ImageScope =
  | { kind: 'page' }
  | { kind: 'diagram'; path: string[] }
  | { kind: 'mindmap'; path: string[] };

/** One Image: where it lives and its id. */
export interface ImageRef {
  scope: ImageScope;
  nodeId: string;
}

export const PAGE_SCOPE: ImageScope = { kind: 'page' };

export type PendingImageFailure = 'missing' | 'not-image' | 'locked' | 'no-pending';

export type PendingImageResult =
  | { ok: true }
  | { ok: false; reason: PendingImageFailure; message: string };

/** A key naming one Image across scopes (jobs, dialogs). */
export const imageScopeKey = (scope: ImageScope, nodeId: string): string =>
  scope.kind === 'page' ? nodeId : `${scope.kind}:${scope.path.join('/')}:${nodeId}`;

const failure = (reason: PendingImageFailure, message: string): PendingImageResult => ({ ok: false, reason, message });

/** The Image `nodeId` in `scope`, or undefined. */
export function getImageNode(state: { nodes: Record<string, NeuroNode> }, scope: ImageScope, nodeId: string): NeuroNode | undefined {
  if (scope.kind === 'page') return state.nodes[nodeId];
  if (scope.kind === 'diagram') {
    return resolveDiagramByPath(state.nodes, scope.path)?.doc.nodes.find((n) => n.id === nodeId);
  }
  return resolveMindMapByPath(state.nodes, scope.path)?.doc.nodes.find((n) => n.id === nodeId);
}

/** Only an AI-generated Image remembers what it was made from, so only it can be regenerated. */
export const canRegenerateImage = (node: Pick<NeuroNode, 'type' | 'data'> | undefined): boolean =>
  node?.type === 'image' && typeof node.data?.aiImage?.prompt === 'string' && node.data.aiImage.prompt.trim().length > 0;

/** Whether the Image (or a Frame / host containing it) is locked; the reason when it is. */
export function imageLockReason(state: { nodes: Record<string, NeuroNode> }, scope: ImageScope, nodeId: string): string | null {
  const target = lockScopes(state, scope, nodeId);
  if (!target) return null;
  return findLockReason(target.target, ...target.enclosing)?.reason ?? null;
}

function lockScopes(state: { nodes: Record<string, NeuroNode> }, scope: ImageScope, nodeId: string) {
  if (scope.kind === 'page') return { target: { nodes: state.nodes, id: nodeId } as LockScope, enclosing: [] as LockScope[] };
  const doc =
    scope.kind === 'diagram'
      ? resolveDiagramByPath(state.nodes, scope.path)?.doc
      : resolveMindMapByPath(state.nodes, scope.path)?.doc;
  if (!doc) return null;
  const inner: Record<string, NeuroNode> = {};
  for (const node of doc.nodes) inner[node.id] = node;
  return { target: { nodes: inner, id: nodeId } as LockScope, enclosing: [{ nodes: state.nodes, id: scope.path[0] }] };
}

/**
 * What choosing the pending image changes on `node`: the picture (Asset, file name, natural size, no
 * external `src`), the pending image gone, and the height following the new picture's shape at the
 * same width. Position and caption are not touched. Null when there is nothing to choose.
 */
export function chooseNewImagePatch(
  node: Pick<NeuroNode, 'width' | 'height' | 'data'>
): { width: number; height: number; data: Partial<NeuroNodeData> } | null {
  const pending = node.data?.pendingImage;
  if (!pending) return null;
  const width = node.width ?? 240;
  const ratio = pending.naturalWidth > 0 && pending.naturalHeight > 0 ? pending.naturalHeight / pending.naturalWidth : null;
  const height = ratio ? Math.max(1, Math.round(width * ratio)) : (node.height ?? 180);
  return {
    width,
    height,
    data: {
      assetId: pending.assetId,
      src: undefined,
      fileName: pending.fileName,
      naturalWidth: pending.naturalWidth,
      naturalHeight: pending.naturalHeight,
      // `aiImage` is kept on purpose: a chosen edited image still offers 「重新生成」 from the original
      // description. The regenerated result is only a pending image, so the user can discard it.
      pendingImage: undefined,
    },
  };
}

type Change = { width?: number; height?: number; data: Partial<NeuroNodeData> };

/** One store write (one Undo step) applying `change` to the Image. */
export function writeImage(store: CanvasToolStore, scope: ImageScope, nodeId: string, change: Change): void {
  if (scope.kind === 'page') {
    store.setState((s) => {
      const node = s.nodes[nodeId];
      if (!node) return;
      if (change.width !== undefined) node.width = change.width;
      if (change.height !== undefined) node.height = change.height;
      const data = { ...node.data, ...change.data };
      for (const key of Object.keys(change.data) as (keyof NeuroNodeData)[]) if (data[key] === undefined) delete data[key];
      node.data = data;
      const page = s.pages[s.activePageId];
      if (page) page.updatedAt = Date.now();
      s.project.updatedAt = Date.now();
    });
    return;
  }
  const patch = {
    ...(change.width !== undefined ? { width: change.width } : {}),
    ...(change.height !== undefined ? { height: change.height } : {}),
    data: change.data,
  };
  const state = store.getState();
  if (scope.kind === 'diagram') state.updateDiagramInnerNode(scope.path, nodeId, patch);
  else state.updateMindMapInnerNode(scope.path, nodeId, patch);
}

export function checkImage(store: CanvasToolStore, scope: ImageScope, nodeId: string): { node: NeuroNode } | { error: PendingImageResult } {
  const state = store.getState();
  const node = getImageNode(state, scope, nodeId);
  if (!node) return { error: failure('missing', `no object with id "${nodeId}"`) };
  if (node.type !== 'image') return { error: failure('not-image', `"${nodeId}" is not an Image`) };
  const locked = imageLockReason(state, scope, nodeId);
  if (locked) return { error: failure('locked', lockedMessage(locked)) };
  return { node };
}

/** Attaches `pending` to the Image, replacing one already there. The Image is otherwise unchanged. */
export function setPendingImage(store: CanvasToolStore, scope: ImageScope, nodeId: string, pending: PendingImage): PendingImageResult {
  const checked = checkImage(store, scope, nodeId);
  if ('error' in checked) return checked.error;
  writeImage(store, scope, nodeId, { data: { pendingImage: { ...pending } } });
  return { ok: true };
}

/** The pending image becomes the Image's picture (see `chooseNewImagePatch`). */
export function chooseNewImage(store: CanvasToolStore, scope: ImageScope, nodeId: string): PendingImageResult {
  const checked = checkImage(store, scope, nodeId);
  if ('error' in checked) return checked.error;
  const patch = chooseNewImagePatch(checked.node);
  if (!patch) return failure('no-pending', `"${nodeId}" has no new image to choose`);
  writeImage(store, scope, nodeId, patch);
  return { ok: true };
}

/** Drops the pending image; the Image is as it was. */
export function discardPendingImage(store: CanvasToolStore, scope: ImageScope, nodeId: string): PendingImageResult {
  const checked = checkImage(store, scope, nodeId);
  if ('error' in checked) return checked.error;
  if (!checked.node.data?.pendingImage) return failure('no-pending', `"${nodeId}" has no new image to discard`);
  writeImage(store, scope, nodeId, { data: { pendingImage: undefined } });
  return { ok: true };
}
