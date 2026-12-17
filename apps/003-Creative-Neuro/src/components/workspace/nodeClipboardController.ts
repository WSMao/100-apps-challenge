/**
 * Creative-Neuro Node Copy / Paste Controller (#99): ⌘C / ⌘V / ⌘X / ⌘D and the context-menu actions.
 * Path: src/components/workspace/nodeClipboardController.ts
 *
 * Resolves which scope owns the keyboard (local sub-canvas > MindMap > Diagram > Page, same order as the global
 * key handler), then runs one action table (`CLIPBOARD_ACTIONS`) shared by the keyboard and every menu. Each scope
 * kind is described once, in `scopeOps`. Text editing is never intercepted: the caller (`handleGlobalKeyDown`)
 * only reaches this module after its editable-target guards.
 */

import { useProjectStore } from '../../store/projectStore.ts';
import { resolveDiagramByPath, resolveMindMapByPath } from '../../engine/index.ts';
import type { NeuroNode, Point } from '../../types/index.ts';
import {
  buildCanvasClip,
  buildMindMapClip,
  clipCenter,
  describePasteNotice,
  mindMapCopyLoss,
  outcomeOf,
  parseNodeClipBundle,
  planCanvasPaste,
  serializeNodeClipBundle,
  sharedMindMapParent,
  singleImageAssetId,
  withImageAsset,
  type ClipboardBundle,
  type CanvasPasteOptions,
  type NodeClipboardPayload,
  type NodeClipPasteOutcome,
  type NodeClipScope,
  type SkippedType,
} from '../../utils/nodeClipboard.ts';
import { clipboardSurfaceKey, resolveClipboardAnchor } from '../../utils/clipboardSurfaces.ts';
import { scopesUnderPointer } from '../../utils/clipboardSurfaces.ts';
import { buildExternalImageClip, buildExternalTextClip } from '../../utils/externalPaste.ts';
import { importImageFile, type ImportedImageFile } from '../../utils/imageImport.ts';
import { getAsset, openProjectId } from '../../db/index.ts';
import { getLocalClipboardScope } from '../../utils/localClipboardScope.ts';
import { resolveActiveDiagramScopePath } from './diagramInteractionScope.ts';
import {
  readClipboardBundle,
  trackClipboardOperation,
  writeClipboardBundle,
} from './systemClipboard.ts';
import { messages } from '../../i18n/index.ts';

type StoreState = ReturnType<typeof useProjectStore.getState>;

/** Where a paste goes when its canvas has no registered surface (no DOM, e.g. unit tests). */
export const DEFAULT_PASTE_ANCHOR: Point = { x: 400, y: 300 };
/** Duplicate pastes the copy this far (px, both axes) from the original. */
export const DUPLICATE_OFFSET = 24;

/** A scope plus the ids currently selected in it. */
export interface ClipTarget {
  scope: NodeClipScope;
  selectedIds: string[];
}

/** What a menu asks for: its own scope, and the right-clicked node (if any). */
export interface ClipRequest {
  scope: NodeClipScope;
  /** The right-clicked node. Acts alone when it is not part of the selection; a MindMap paste attaches under it. */
  nodeId?: string;
  /** Screen position paste is anchored to (defaults to the last mouse position). */
  pointer?: Point | null;
}

// ----------------------------------------------------------------------------------------------
// Per-scope operations: the single place that dispatches on scope kind
// ----------------------------------------------------------------------------------------------

interface ScopeOps {
  /** Ids selected in this scope right now. */
  selection(state: StoreState): string[];
  buildClip(state: StoreState, selectedIds: string[]): { clip: NodeClipboardPayload; loss: SkippedType[] } | null;
  /** False when objects cannot be removed here (a Reading document): Cut then never touches the clipboard. */
  canRemove(state: StoreState): boolean;
  remove(state: StoreState, nodeIds: string[]): void;
  paste(
    state: StoreState,
    clip: NodeClipboardPayload,
    anchor: Point,
    options?: CanvasPasteOptions
  ): NodeClipPasteOutcome | null;
}

const samePath = (a: string[], b: string[]) => a.length === b.length && a.every((s, i) => s === b[i]);

function scopeOps(scope: NodeClipScope): ScopeOps {
  switch (scope.kind) {
    case 'page':
      return {
        selection: (state) => state.selectedNodeIds,
        buildClip: (state, ids) => {
          const page = state.pages[state.activePageId];
          const nodeIds = page ? page.nodeIds : Object.keys(state.nodes);
          const edgeIds = page ? page.edgeIds : Object.keys(state.edges);
          const clip = buildCanvasClip(
            nodeIds.map((id) => state.nodes[id]).filter((n): n is NeuroNode => Boolean(n)),
            edgeIds.map((id) => state.edges[id]).filter(Boolean),
            ids
          );
          return clip && { clip, loss: [] };
        },
        canRemove: () => true,
        remove: (state, ids) => state.batchDelete(ids, []),
        paste: (state, clip, anchor, options) => state.pasteNodeClip(scope, clip, anchor, options),
      };
    case 'diagram':
      return {
        selection: (state) => {
          const sel = state.activeDiagramSelection;
          return sel && samePath(sel.diagramPath, scope.path) ? sel.nodeIds : [];
        },
        buildClip: (state, ids) => {
          const doc = resolveDiagramByPath(state.nodes, scope.path)?.doc;
          const clip = doc ? buildCanvasClip(doc.nodes, doc.edges, ids) : null;
          return clip && { clip, loss: [] };
        },
        canRemove: (state) => resolveDiagramByPath(state.nodes, scope.path)?.doc.mode !== 'reading',
        remove: (state, ids) => state.deleteDiagramSelection(scope.path, { nodeIds: ids }),
        paste: (state, clip, anchor, options) => state.pasteNodeClip(scope, clip, anchor, options),
      };
    case 'mindmap':
      return {
        selection: (state) => {
          const sel = state.activeMindMapSelection;
          return sel && samePath(sel.mindmapPath, scope.path) ? sel.nodeIds : [];
        },
        buildClip: (state, ids) => {
          const doc = resolveMindMapByPath(state.nodes, scope.path)?.doc;
          const clip = doc ? buildMindMapClip(doc, ids) : null;
          return clip && doc ? { clip, loss: mindMapCopyLoss(doc, clip) } : null;
        },
        canRemove: (state) => resolveMindMapByPath(state.nodes, scope.path)?.doc.mode === 'editing',
        remove: (state, ids) =>
          state.deleteMindMapSelection(scope.path, { nodeIds: ids, deleteSubtree: true }),
        paste: (state, clip, anchor) => state.pasteNodeClip(scope, clip, anchor),
      };
    case 'local': {
      const local = () => getLocalClipboardScope();
      return {
        selection: () => local()?.read().selectedIds ?? [],
        buildClip: (_state, ids) => {
          const canvas = local()?.read();
          const clip = canvas ? buildCanvasClip(canvas.nodes, canvas.edges, ids) : null;
          return clip && { clip, loss: [] };
        },
        canRemove: () => Boolean(local()),
        remove: (_state, ids) => local()?.remove(ids),
        paste: (_state, clip, anchor, options) => {
          const adapter = local();
          if (!adapter) return null;
          const plan = planCanvasPaste(clip, { kind: 'diagram' }, anchor, adapter.read().nodes, options);
          if (plan.nodes.length > 0) adapter.insert({ ...plan, selectIds: plan.rootIds });
          return outcomeOf(plan);
        },
      };
    }
  }
}

// ----------------------------------------------------------------------------------------------
// Scope resolution
// ----------------------------------------------------------------------------------------------

/**
 * The editable MindMap / Diagram under the mouse (innermost first), or `null`. A Reading document cannot
 * receive anything, so the pointer passes through it to the owner behind. Actions that need a selection
 * (copy / cut / duplicate) only take a hovered scope that has one, so a selection elsewhere still works.
 */
function hoveredScope(state: StoreState, needsSelection: boolean): NodeClipScope | null {
  for (const candidate of scopesUnderPointer(lastPointer)) {
    if (candidate.kind === 'mindmap') {
      const mmDoc = resolveMindMapByPath(state.nodes, candidate.path)?.doc;
      if (!mmDoc || mmDoc.mode === 'reading') continue;
      const selected = scopeOps(candidate).selection(state);
      if (needsSelection && selected.length === 0) continue;
      return { ...candidate, parentId: selected[0] ?? null };
    }
    if (candidate.kind !== 'diagram') continue;
    const dgDoc = resolveDiagramByPath(state.nodes, candidate.path)?.doc;
    if (!dgDoc || dgDoc.mode === 'reading') continue;
    if (needsSelection && scopeOps(candidate).selection(state).length === 0) continue;
    return candidate;
  }
  return null;
}

/** The scope that owns the keyboard right now; `null` when none. */
function inferKeyboardScope(state: StoreState, needsSelection: boolean): NodeClipScope | null {
  if (getLocalClipboardScope()) return { kind: 'local' };
  if (state.focusedNestedDiagramTarget) return null;
  const hovered = hoveredScope(state, needsSelection);
  if (hovered) return hovered;

  // MindMap: an inner selection, or the focused MindMap with nothing selected
  const focusPath = state.focusedMindMapId
    ? state.focusedMindMapPath.length > 0
      ? state.focusedMindMapPath
      : [state.focusedMindMapId]
    : null;
  const msel = state.activeMindMapSelection;
  if (msel && msel.mindmapPath.length > 0 && (!focusPath || samePath(msel.mindmapPath, focusPath))) {
    const hasInner =
      msel.nodeIds.length + msel.edgeIds.length + msel.summaryIds.length + msel.boundaryIds.length > 0;
    if (hasInner && resolveMindMapByPath(state.nodes, msel.mindmapPath)) {
      return { kind: 'mindmap', path: msel.mindmapPath, parentId: msel.nodeIds[0] ?? null };
    }
  }
  if (focusPath && resolveMindMapByPath(state.nodes, focusPath)) {
    return { kind: 'mindmap', path: focusPath, parentId: null };
  }

  // Diagram: an inner selection in Editing, or Focus
  const diagramPath = resolveActiveDiagramScopePath(state);
  if (diagramPath && resolveDiagramByPath(state.nodes, diagramPath)) {
    return { kind: 'diagram', path: diagramPath };
  }
  if (state.focusedDiagramId) return null;

  return { kind: 'page' };
}

/**
 * The scope and selection an action works on: the keyboard's scope, or the menu's own `request.scope`
 * (never a stale selection elsewhere). A right-clicked node outside the selection is acted on alone.
 */
export function resolveClipTarget(
  state: StoreState,
  request?: ClipRequest,
  needsSelection = false
): ClipTarget | null {
  let scope = request?.scope ?? inferKeyboardScope(state, needsSelection);
  if (!scope) return null;
  if (scope.kind === 'mindmap' && request) scope = { ...scope, parentId: request.nodeId ?? null };
  let selectedIds = scopeOps(scope).selection(state);
  if (request?.nodeId && !selectedIds.includes(request.nodeId)) selectedIds = [request.nodeId];
  return { scope, selectedIds };
}

// ----------------------------------------------------------------------------------------------
// Actions
// ----------------------------------------------------------------------------------------------

let lastPointer: Point | null = null;
export function recordPointerPosition(x: number, y: number): void {
  lastPointer = { x, y };
}

function notify(message: string | null): void {
  if (message) useProjectStore.getState().setToolFeedback({ message, timestamp: Date.now() });
}


/** The target's clip, or null when there is nothing copyable. */
function prepareClip(state: StoreState, target: ClipTarget) {
  if (target.selectedIds.length === 0) return null;
  const built = scopeOps(target.scope).buildClip(state, target.selectedIds);
  return built && { ...built, bundle: serializeNodeClipBundle(built.clip) };
}

function transferNotice(verb: 'Copied' | 'Cut', count: number, loss: SkippedType[], inAppOnly = false): string {
  const m = messages().clipboard;
  const lost = loss.length > 0 ? m.notIncluded(loss.map((l) => `${l.type} x${l.count}`).join(', ')) : '';
  const scopeNote = inAppOnly ? m.inAppOnly : '';
  return `${verb === 'Copied' ? m.copied(count) : m.cutDone(count)}${lost}${scopeNote}`;
}

/** An image as PNG, converting other formats where the browser can draw them; null when it can't. */
async function asPng(image: Blob): Promise<Blob | null> {
  if (image.type === 'image/png') return image;
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return null;
  try {
    const bitmap = await createImageBitmap(image);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    return await canvas.convertToBlob({ type: 'image/png' });
  } catch {
    return null;
  }
}

/** The picture of a copy of one image node: its stored asset, or (older nodes) its data-URL `src`. */
async function copiedImageSource(clip: NodeClipboardPayload): Promise<Blob | null> {
  if (clip.nodes.length !== 1 || clip.nodes[0].type !== 'image') return null;
  const assetId = singleImageAssetId(clip);
  const asset = assetId ? await getAsset(assetId, openProjectId()) : undefined;
  if (asset?.blob) return asset.blob;
  const dataUrl = asset?.dataUrl ?? clip.nodes[0].data?.src;
  return typeof dataUrl === 'string' && dataUrl.startsWith('data:image/') ? (await fetch(dataUrl)).blob() : null;
}

/** A copy of one image node also carries the image itself (#176). */
async function withCopiedImage(bundle: ClipboardBundle, clip: NodeClipboardPayload): Promise<ClipboardBundle> {
  try {
    const source = await copiedImageSource(clip);
    const png = source && (await asPng(source));
    return png ? { ...bundle, image: png } : bundle;
  } catch {
    return bundle; // the node payload alone still copies
  }
}

async function copy(target: ClipTarget): Promise<boolean> {
  const prepared = prepareClip(useProjectStore.getState(), target);
  if (!prepared) return false;
  const bundle = await withCopiedImage(prepared.bundle, prepared.clip);
  const systemOk = await writeClipboardBundle(bundle, { rememberInApp: true });
  notify(transferNotice('Copied', prepared.clip.nodes.length, prepared.loss, !systemOk));
  return true;
}

/** Cut removes the objects only after the system clipboard confirmed the write, as ONE Undo step. */
async function cut(target: ClipTarget): Promise<boolean> {
  const state = useProjectStore.getState();
  const prepared = prepareClip(state, target);
  if (!prepared) return false;
  const ops = scopeOps(target.scope);
  if (!ops.canRemove(state)) {
    notify(messages().clipboard.cutReadOnly);
    return false;
  }
  const written = await writeClipboardBundle(await withCopiedImage(prepared.bundle, prepared.clip), {
    rememberInApp: false,
  });
  if (!written) {
    notify(messages().clipboard.cutFailed);
    return false;
  }
  // Re-check after the asynchronous write: the document may have switched to Reading meanwhile
  const latest = useProjectStore.getState();
  if (!ops.canRemove(latest)) return false;
  ops.remove(latest, prepared.clip.nodes.map((n) => n.id));
  notify(transferNotice('Cut', prepared.clip.nodes.length, prepared.loss));
  return true;
}

function pasteAt(
  target: ClipTarget,
  clip: NodeClipboardPayload,
  anchor: Point,
  options?: CanvasPasteOptions
): boolean {
  const outcome = scopeOps(target.scope).paste(useProjectStore.getState(), clip, anchor, options);
  if (outcome) notify(describePasteNotice(outcome.pastedCount, outcome.skipped));
  return Boolean(outcome);
}

/**
 * The ONE Shape / Text whose text a foreign paste replaces: exactly one object is selected on this Page /
 * Diagram canvas, it is a Shape or Text, and it is not locked. With 0, 2+ or another type selected it is `null`
 * and the text pastes as a new Text node instead. (Inline editing never gets here: the key handler skips it.)
 */
function replaceableTextHolder(state: StoreState, target: ClipTarget): NeuroNode | null {
  const { scope, selectedIds } = target;
  if (selectedIds.length !== 1) return null;
  let node: NeuroNode | undefined;
  if (scope.kind === 'page') {
    node = state.nodes[selectedIds[0]];
  } else if (scope.kind === 'diagram') {
    const doc = resolveDiagramByPath(state.nodes, scope.path)?.doc;
    if (!doc || doc.mode === 'reading') return null;
    node = doc.nodes.find((n) => n.id === selectedIds[0]);
  } else {
    return null;
  }
  if (!node || node.locked || node.data?.locked) return null;
  return node.type === 'text' || node.type === 'shape' ? node : null;
}

/** Puts `label` on the node as ONE Undo step (the selection and the node's geometry stay as they are). */
function replaceNodeText(target: ClipTarget, nodeId: string, label: string): void {
  const state = useProjectStore.getState();
  if (target.scope.kind === 'diagram') {
    state.updateDiagramInnerNode(target.scope.path, nodeId, { data: { label } });
  } else {
    state.updateNodeData(nodeId, { label });
  }
  notify(messages().clipboard.replacedText);
}

/** What a paste carries: this App's nodes, an external image / text as a new node, or text that replaces a node's text. */
type PasteContent =
  | { kind: 'clip'; clip: NodeClipboardPayload }
  | { kind: 'replace'; nodeId: string; label: string };

/**
 * Priority: this App's own payload, then an external image, then external plain text. Plain text replaces the
 * text of the single selected Shape / Text; otherwise it becomes a new Text node.
 */
async function contentFromClipboard(target: ClipTarget): Promise<PasteContent | null> {
  const bundle = await readClipboardBundle();
  const own = parseNodeClipBundle(bundle);
  if (own) return { kind: 'clip', clip: await restoreMissingImage(own, bundle?.image) };
  if (bundle?.image) {
    const imported = await importPastedImage(bundle.image);
    if (imported) return { kind: 'clip', clip: buildExternalImageClip(imported) };
  }
  if (!bundle?.text) return null;
  const textClip = buildExternalTextClip(bundle.text);
  if (!textClip) return null;
  const holder = replaceableTextHolder(useProjectStore.getState(), target);
  if (holder) return { kind: 'replace', nodeId: holder.id, label: textClip.nodes[0].data.label as string };
  return { kind: 'clip', clip: textClip };
}

/**
 * A copied image node whose image is no longer stored (cleaned up in a later session, #128) is
 * restored from the image the copy carried (#176), instead of pasting a broken image.
 */
async function restoreMissingImage(clip: NodeClipboardPayload, image: Blob | undefined): Promise<NodeClipboardPayload> {
  const assetId = singleImageAssetId(clip);
  if (!assetId || !image || (await getAsset(assetId, openProjectId()))) return clip;
  const imported = await importPastedImage(image);
  return imported ? withImageAsset(clip, imported.assetId) : clip;
}

async function importPastedImage(blob: Blob): Promise<ImportedImageFile | null> {
  try {
    const ext = (blob.type.split('/')[1] || 'png').split('+')[0];
    const file = new File([blob], `Pasted image.${ext}`, { type: blob.type || 'image/png' });
    return await importImageFile(file, useProjectStore.getState().project.id);
  } catch {
    return null;
  }
}

/** Reads the system clipboard and pastes it at the pointer: own nodes, else an external image, else text. */
async function paste(target: ClipTarget, pointer: Point | null): Promise<boolean> {
  const content = await contentFromClipboard(target);
  if (!content) return false;
  if (content.kind === 'replace') {
    replaceNodeText(target, content.nodeId, content.label);
    return true;
  }
  const clip = content.clip;
  const anchor = resolveClipboardAnchor(clipboardSurfaceKey(target.scope), pointer) ?? DEFAULT_PASTE_ANCHOR;
  return pasteAt(target, clip, anchor);
}

/** Duplicate: paste the copy next to the original (a MindMap node becomes its own sibling), clipboard untouched. */
async function duplicate(target: ClipTarget): Promise<boolean> {
  const state = useProjectStore.getState();
  const prepared = prepareClip(state, target);
  if (!prepared) return false;
  let scope = target.scope;
  if (scope.kind === 'mindmap') {
    const mm = resolveMindMapByPath(state.nodes, scope.path);
    scope = { ...scope, parentId: mm?.doc.autoLayout ? sharedMindMapParent(mm.doc, prepared.clip) : null };
  }
  const center = clipCenter(prepared.clip);
  return pasteAt(
    { scope, selectedIds: target.selectedIds },
    prepared.clip,
    { x: center.x + DUPLICATE_OFFSET, y: center.y + DUPLICATE_OFFSET },
    // The copy sits 24px from its original, i.e. still over it: a Frame must not adopt its own copy
    { ignoreFrameIds: prepared.clip.nodes.map((n) => n.id) }
  );
}

export type ClipboardActionId = 'copy' | 'cut' | 'duplicate' | 'paste';

export interface ClipboardAction {
  id: ClipboardActionId;
  label: string;
  /** Display text of the shortcut. */
  shortcut: string;
  /** Letter key pressed together with ⌘ / Ctrl. */
  key: string;
  /** False for Paste, which also works with nothing selected. */
  needsSelection: boolean;
  run(target: ClipTarget, pointer: Point | null): Promise<boolean>;
}

/** The one definition of the clipboard actions: keyboard shortcuts and every context menu read this table. */
export const CLIPBOARD_ACTIONS: ReadonlyArray<ClipboardAction> = [
  { id: 'copy', get label() { return messages().clipboard.copy; }, shortcut: '⌘C', key: 'c', needsSelection: true, run: (t) => copy(t) },
  { id: 'cut', get label() { return messages().clipboard.cut; }, shortcut: '⌘X', key: 'x', needsSelection: true, run: (t) => cut(t) },
  { id: 'duplicate', get label() { return messages().clipboard.duplicate; }, shortcut: '⌘D', key: 'd', needsSelection: true, run: (t) => duplicate(t) },
  { id: 'paste', get label() { return messages().clipboard.paste; }, shortcut: '⌘V', key: 'v', needsSelection: false, run: (t, p) => paste(t, p) },
];

/** The table entry for `id` (menus read its label and shortcut). */
export function getClipboardAction(id: ClipboardActionId): ClipboardAction {
  return CLIPBOARD_ACTIONS.find((a) => a.id === id)!;
}

/** Menu entry point: runs one action against the menu's own scope. */
export function runClipboardAction(id: ClipboardActionId, request: ClipRequest): Promise<boolean> {
  const target = resolveClipTarget(useProjectStore.getState(), request);
  if (!target) return Promise.resolve(false);
  const pointer = request.pointer === undefined ? lastPointer : request.pointer;
  return trackClipboardOperation(getClipboardAction(id).run(target, pointer));
}

// ----------------------------------------------------------------------------------------------
// Keyboard entry (called from handleGlobalKeyDown after its text-editing guards)
// ----------------------------------------------------------------------------------------------

export interface ClipboardKeyEvent {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  preventDefault?: () => void;
}

/** Returns true when the key was consumed. Plain ⌘/Ctrl + C / X / V / D only; never while editing text. */
export function handleClipboardKey(state: StoreState, e: ClipboardKeyEvent): boolean {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return false;
  const action = CLIPBOARD_ACTIONS.find((a) => a.key === e.key.toLowerCase());
  if (!action) return false;
  // Inline editing of a MindMap node owns the keyboard
  if (state.activeMindMapSelection?.editingItemId || state.editingNodeId) return false;

  const target = resolveClipTarget(state, undefined, action.needsSelection);
  if (!target) return false;
  if (action.needsSelection && !prepareClip(state, target)) return false;
  // Paste keeps the browser's own paste event; the others replace the native copy / cut / bookmark behaviour
  if (action.id !== 'paste') e.preventDefault?.();
  void trackClipboardOperation(action.run(target, lastPointer));
  return true;
}
