/**
 * Creative-Neuro Node Copy / Paste Controller (#99): ⌘C / ⌘V / ⌘X / ⌘D and the context-menu actions.
 * Path: src/components/workspace/nodeClipboardController.ts
 *
 * Resolves which scope owns the keyboard (MindMap > Diagram > Page, same order as the global key
 * handler), builds / applies the pure clipboard plans through the store, and talks to the system
 * clipboard (`navigator.clipboard`). Text editing is never intercepted: the caller
 * (`handleGlobalKeyDown`) only reaches this module after its editable-target guards.
 */

import { useProjectStore } from '../../store/projectStore.ts';
import {
  resolveDiagramByPath,
  resolveMindMapByPath,
} from '../../engine/index.ts';
import type { NeuroNode, Point } from '../../types/index.ts';
import {
  buildCanvasClip,
  buildMindMapClip,
  clipCenter,
  describePasteNotice,
  parseNodeClip,
  serializeNodeClip,
  sharedMindMapParent,
  type NodeClipboardPayload,
  type NodeClipPasteOutcome,
  type NodeClipScope,
} from '../../utils/nodeClipboard.ts';
import {
  clipboardSurfaceKey,
  resolveClipboardAnchor,
} from '../../utils/clipboardSurfaces.ts';
import { resolveActiveDiagramScopePath } from './diagramInteractionScope.ts';

type StoreState = ReturnType<typeof useProjectStore.getState>;

// ----------------------------------------------------------------------------------------------
// System clipboard port (the only mockable boundary)
// ----------------------------------------------------------------------------------------------

export interface ClipboardPort {
  readText(): Promise<string>;
  writeText(text: string): Promise<void>;
}

const systemClipboard: ClipboardPort = {
  readText: () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      return Promise.reject(new Error('Clipboard read unavailable'));
    }
    return navigator.clipboard.readText();
  },
  writeText: (text) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      return Promise.reject(new Error('Clipboard write unavailable'));
    }
    return navigator.clipboard.writeText(text);
  },
};

let port: ClipboardPort = systemClipboard;
/** Test seam: replace the system clipboard; pass nothing to restore `navigator.clipboard`. */
export function setClipboardPort(next?: ClipboardPort): void {
  port = next ?? systemClipboard;
}

/** Last copied payload, used ONLY when the system clipboard cannot be read (permission denied). */
let memoryFallback: string | null = null;

let pending: Promise<unknown> = Promise.resolve();
/** Resolves when every clipboard operation started so far has finished (tests / E2E sync). */
export function whenClipboardIdle(): Promise<void> {
  return pending.then(
    () => undefined,
    () => undefined
  );
}
function track<T>(p: Promise<T>): Promise<T> {
  pending = p;
  return p;
}

let lastPointer: { x: number; y: number } | null = null;
export function noteClipboardPointer(x: number, y: number): void {
  lastPointer = { x, y };
}

// ----------------------------------------------------------------------------------------------
// Scope resolution
// ----------------------------------------------------------------------------------------------

export interface ResolvedClipScope {
  scope: NodeClipScope;
  selectedIds: string[];
}

const samePath = (a: string[], b: string[]) => a.length === b.length && a.every((s, i) => s === b[i]);

/** Which container owns copy / paste right now; `null` when none (a legacy Focus overlay etc.). */
export function resolveClipboardScope(state: StoreState): ResolvedClipScope | null {
  if (state.focusedNestedDiagramTarget) return null;

  // MindMap: an inner selection (or the focused MindMap with nothing selected)
  const focusPath = state.focusedMindMapId
    ? state.focusedMindMapPath.length > 0
      ? state.focusedMindMapPath
      : [state.focusedMindMapId]
    : null;
  const msel = state.activeMindMapSelection;
  const mselMatches = Boolean(msel && (!focusPath || samePath(msel.mindmapPath, focusPath)));
  if (msel && mselMatches && msel.mindmapPath.length > 0) {
    const hasInner =
      msel.nodeIds.length > 0 ||
      msel.edgeIds.length > 0 ||
      msel.summaryIds.length > 0 ||
      msel.boundaryIds.length > 0;
    if (hasInner && resolveMindMapByPath(state.nodes, msel.mindmapPath)) {
      return {
        scope: { kind: 'mindmap', path: msel.mindmapPath, parentId: msel.nodeIds[0] ?? null },
        selectedIds: msel.nodeIds,
      };
    }
  }
  if (focusPath && resolveMindMapByPath(state.nodes, focusPath)) {
    return { scope: { kind: 'mindmap', path: focusPath, parentId: null }, selectedIds: [] };
  }

  // Diagram: inner selection in Editing, or Focus
  const diagramPath = resolveActiveDiagramScopePath(state);
  if (diagramPath && resolveDiagramByPath(state.nodes, diagramPath)) {
    const sel = state.activeDiagramSelection;
    const belongs = Boolean(sel && samePath(sel.diagramPath, diagramPath));
    return {
      scope: { kind: 'diagram', path: diagramPath },
      selectedIds: belongs && sel ? sel.nodeIds : [],
    };
  }
  if (state.focusedDiagramId) return null;

  return { scope: { kind: 'page' }, selectedIds: state.selectedNodeIds };
}

/**
 * The scope a context menu addresses explicitly (so a stale selection elsewhere can never be copied):
 * the Page (`diagramPath` omitted), a Diagram, or a MindMap (`mindmapParentId` = the node pastes attach to).
 */
export function resolveMenuClipboardScope(
  target: { diagramPath?: string[]; mindmapPath?: string[]; mindmapParentId?: string | null }
): ResolvedClipScope {
  const state = useProjectStore.getState();
  if (target.mindmapPath) {
    const sel = state.activeMindMapSelection;
    const belongs = Boolean(sel && samePath(sel.mindmapPath, target.mindmapPath));
    return {
      scope: { kind: 'mindmap', path: target.mindmapPath, parentId: target.mindmapParentId ?? null },
      selectedIds: belongs && sel ? sel.nodeIds : [],
    };
  }
  if (target.diagramPath) {
    const sel = state.activeDiagramSelection;
    const belongs = Boolean(sel && samePath(sel.diagramPath, target.diagramPath));
    return {
      scope: { kind: 'diagram', path: target.diagramPath },
      selectedIds: belongs && sel ? sel.nodeIds : [],
    };
  }
  return { scope: { kind: 'page' }, selectedIds: state.selectedNodeIds };
}

function buildClip(state: StoreState, resolved: ResolvedClipScope): NodeClipboardPayload | null {
  const { scope, selectedIds } = resolved;
  if (selectedIds.length === 0) return null;
  if (scope.kind === 'page') {
    const page = state.pages[state.activePageId];
    const ids = page ? page.nodeIds : Object.keys(state.nodes);
    const edgeIds = page ? page.edgeIds : Object.keys(state.edges);
    return buildCanvasClip(
      ids.map((id) => state.nodes[id]).filter((n): n is NeuroNode => Boolean(n)),
      edgeIds.map((id) => state.edges[id]).filter(Boolean),
      selectedIds
    );
  }
  if (scope.kind === 'diagram') {
    const doc = resolveDiagramByPath(state.nodes, scope.path)?.doc;
    return doc ? buildCanvasClip(doc.nodes, doc.edges, selectedIds) : null;
  }
  const doc = resolveMindMapByPath(state.nodes, scope.path)?.doc;
  return doc ? buildMindMapClip(doc, selectedIds) : null;
}

/** True when ⌘C / ⌘X / ⌘D have something to act on in the scope that owns the keyboard. */
export function hasCopyableSelection(state: StoreState): boolean {
  const resolved = resolveClipboardScope(state);
  return Boolean(resolved && buildClip(state, resolved));
}

function notify(message: string | null): void {
  if (!message) return;
  useProjectStore.getState().setToolFeedback({ message, timestamp: Date.now() });
}

function anchorFor(scope: NodeClipScope, pointer: { x: number; y: number } | null): Point {
  return resolveClipboardAnchor(clipboardSurfaceKey(scope), pointer) ?? { x: 400, y: 300 };
}

// ----------------------------------------------------------------------------------------------
// Copy / Cut
// ----------------------------------------------------------------------------------------------

async function writeClip(clip: NodeClipboardPayload): Promise<void> {
  const text = serializeNodeClip(clip);
  memoryFallback = text;
  try {
    await port.writeText(text);
  } catch {
    // The in-memory copy still serves Paste inside this App
  }
}

/** ⌘C: copies the selection (Frame descendants included, Connectors with both ends only). */
export function copySelection(override?: ResolvedClipScope): Promise<boolean> {
  const state = useProjectStore.getState();
  const resolved = override ?? resolveClipboardScope(state);
  const clip = resolved ? buildClip(state, resolved) : null;
  if (!clip) return Promise.resolve(false);
  return track(
    writeClip(clip).then(() => {
      notify(`Copied ${clip.nodes.length} object${clip.nodes.length === 1 ? '' : 's'}`);
      return true;
    })
  );
}

/** ⌘X: copies, then deletes the selection (and Frame descendants) as ONE Undo step. */
export function cutSelection(override?: ResolvedClipScope): Promise<boolean> {
  const state = useProjectStore.getState();
  const resolved = override ?? resolveClipboardScope(state);
  const clip = resolved ? buildClip(state, resolved) : null;
  if (!resolved || !clip) return Promise.resolve(false);

  const nodeIds = clip.nodes.map((n) => n.id);
  const { scope } = resolved;
  if (scope.kind === 'page') {
    state.batchDelete(nodeIds, []);
  } else if (scope.kind === 'diagram') {
    state.deleteDiagramSelection(scope.path, { nodeIds });
  } else {
    const resolvedMm = resolveMindMapByPath(state.nodes, scope.path);
    if (!resolvedMm || resolvedMm.doc.mode === 'reading') return Promise.resolve(false);
    state.deleteMindMapSelection(scope.path, { nodeIds, deleteSubtree: true });
  }
  return track(
    writeClip(clip).then(() => {
      notify(`Cut ${clip.nodes.length} object${clip.nodes.length === 1 ? '' : 's'}`);
      return true;
    })
  );
}

// ----------------------------------------------------------------------------------------------
// Paste / Duplicate
// ----------------------------------------------------------------------------------------------

function applyPaste(
  resolved: ResolvedClipScope,
  clip: NodeClipboardPayload,
  anchor: Point
): NodeClipPasteOutcome | null {
  const outcome = useProjectStore.getState().pasteNodeClip(resolved.scope, clip, anchor);
  if (outcome) notify(describePasteNotice(outcome.pastedCount, outcome.skipped));
  return outcome;
}

export type PasteResult = 'pasted' | 'foreign' | 'unavailable';

/**
 * ⌘V / menu Paste. Reads the system clipboard (falling back to the in-App copy ONLY when the read
 * itself is refused), ignores anything that is not this App's versioned payload, and pastes at the
 * pointer (the scope's visible centre when the pointer is not over its canvas).
 */
export function pasteClipboard(options?: {
  pointer?: { x: number; y: number } | null;
  scope?: ResolvedClipScope;
}): Promise<PasteResult> {
  const resolved = options?.scope ?? resolveClipboardScope(useProjectStore.getState());
  if (!resolved) return Promise.resolve('unavailable');
  const pointer = options && 'pointer' in options ? options.pointer ?? null : lastPointer;
  return track(
    (async (): Promise<PasteResult> => {
      let text: string | null;
      try {
        text = await port.readText();
      } catch {
        text = memoryFallback;
      }
      const clip = parseNodeClip(text);
      if (!clip) return 'foreign';
      const outcome = applyPaste(resolved, clip, anchorFor(resolved.scope, pointer));
      return outcome ? 'pasted' : 'unavailable';
    })()
  );
}

const DUPLICATE_OFFSET = 24;

/** ⌘D: duplicates the selection next to the original (MindMap: as a sibling) without touching the clipboard. */
export function duplicateSelection(override?: ResolvedClipScope): boolean {
  const state = useProjectStore.getState();
  const resolved = override ?? resolveClipboardScope(state);
  const clip = resolved ? buildClip(state, resolved) : null;
  if (!resolved || !clip) return false;

  let scope = resolved.scope;
  if (scope.kind === 'mindmap') {
    const mm = resolveMindMapByPath(state.nodes, scope.path);
    const parentId = mm ? sharedMindMapParent(mm.doc, clip) : null;
    scope = { ...scope, parentId: mm?.doc.autoLayout ? parentId : null };
  }
  const center = clipCenter(clip);
  const outcome = applyPaste(
    { scope, selectedIds: resolved.selectedIds },
    clip,
    { x: center.x + DUPLICATE_OFFSET, y: center.y + DUPLICATE_OFFSET }
  );
  return Boolean(outcome);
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
  const key = e.key.toLowerCase();
  if (key !== 'c' && key !== 'x' && key !== 'v' && key !== 'd') return false;
  // Inline editing of a MindMap node owns the keyboard
  if (state.activeMindMapSelection?.editingItemId) return false;
  if (state.editingNodeId) return false;

  switch (key) {
    case 'c':
      if (!hasCopyableSelection(state)) return false;
      e.preventDefault?.();
      void copySelection();
      return true;
    case 'x':
      if (!hasCopyableSelection(state)) return false;
      e.preventDefault?.();
      void cutSelection();
      return true;
    case 'd':
      if (!hasCopyableSelection(state)) return false;
      e.preventDefault?.();
      duplicateSelection();
      return true;
    default: {
      if (!resolveClipboardScope(state)) return false;
      void pasteClipboard();
      return true;
    }
  }
}
