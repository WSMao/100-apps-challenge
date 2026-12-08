/**
 * Creative-Neuro Store Subsystem - Node Clipboard Slice (#99)
 * Path: src/store/slices/nodeClipboardSlice.ts
 *
 * `pasteNodeClip` pastes a node clipboard payload into a Page, a Diagram or a MindMap as ONE atomic
 * transaction (a single `set` => a single Undo step), selecting the pasted objects. Each scope kind has its
 * own function below; the action only dispatches.
 */

import type { NeuroNode, Point } from '../../types/index.ts';
import {
  allocateMermaidId,
  applyDiagramElkLayout,
  isNodeTypeInMermaidScope,
  mermaidIdPrefixFor,
  resolveDiagramByPath,
  resolveMindMapByPath,
} from '../../engine/index.ts';
import {
  applyMindMapPaste,
  outcomeOf,
  planCanvasPaste,
  planMindMapPaste,
  type CanvasPasteOptions,
  type NodeClipboardPayload,
  type NodeClipPasteOutcome,
  type NodeClipScope,
} from '../../utils/nodeClipboard.ts';
import type { StoreGet, StoreSet } from './types.ts';
import { relayoutActivePageIfContinuous } from './pageLayout.ts';

/** Selection literal shared by the Diagram and MindMap paste (no inline editing, nothing else selected). */
const noEditing = () => ({ edgeIds: [] as string[], editingItemId: null, editingInitialValue: null });

export const createNodeClipboardSlice = (set: StoreSet, get: StoreGet) => {
  const pasteIntoPage = (
    clip: NodeClipboardPayload,
    anchor: Point,
    options: CanvasPasteOptions
  ): NodeClipPasteOutcome | null => {
    const state = get();
    const page = state.pages[state.activePageId];
    if (!page) return null;
    const existing = page.nodeIds
      .map((id) => state.nodes[id])
      .filter((n): n is NeuroNode => Boolean(n));
    const plan = planCanvasPaste(clip, { kind: 'page' }, anchor, existing, options);
    if (plan.nodes.length === 0) return outcomeOf(plan);
    set((s) => {
      const p = s.pages[s.activePageId];
      for (const n of plan.nodes) {
        s.nodes[n.id] = n;
        p.nodeIds.push(n.id);
      }
      for (const e of plan.edges) {
        s.edges[e.id] = e;
        p.edgeIds.push(e.id);
      }
      for (const u of plan.updatedExisting) {
        const target = s.nodes[u.id];
        if (target) {
          target.width = u.width;
          target.height = u.height;
        }
      }
      // #115: Continuous Page => the Page's direction / Auto Layout decides the pasted objects' placement
      // (this also covers MindMap -> Page); otherwise the plan's own positions (MindMap layout replica) stay.
      relayoutActivePageIfContinuous(s);
      p.updatedAt = Date.now();
      s.project.updatedAt = Date.now();
      s.selectedNodeIds = plan.rootIds;
      s.selectedEdgeIds = [];
      s.activeDiagramSelection = null;
      s.activeMindMapSelection = null;
    });
    return outcomeOf(plan);
  };

  const pasteIntoDiagram = (
    path: string[],
    clip: NodeClipboardPayload,
    anchor: Point,
    options: CanvasPasteOptions
  ): NodeClipPasteOutcome | null => {
    const resolved = resolveDiagramByPath(get().nodes, path);
    if (!resolved || resolved.doc.mode === 'reading') return null;
    const doc = resolved.doc;
    const plan = planCanvasPaste(
      clip,
      { kind: 'diagram', pureMermaidType: doc.pureMermaidMode ? doc.mermaidType || 'flowchart' : null },
      anchor,
      doc.nodes,
      options
    );
    if (plan.nodes.length === 0) return outcomeOf(plan);

    get().updateDiagramDocument(path, (current) => {
      const grown = new Map(plan.updatedExisting.map((u) => [u.id, u]));
      const base = current.nodes.map((n) => {
        const u = grown.get(n.id);
        return u ? { ...n, width: u.width, height: u.height } : n;
      });
      let counters = current.mermaidIdCounters;
      const added: NeuroNode[] = [];
      for (const n of plan.nodes) {
        if (!isNodeTypeInMermaidScope(n.type, 'flowchart')) {
          added.push(n);
          continue;
        }
        const alloc = allocateMermaidId(
          counters,
          [...base, ...added],
          mermaidIdPrefixFor(n.type, n.data.shapeType)
        );
        counters = alloc.counters;
        added.push({ ...n, data: { ...n.data, mermaidId: alloc.mermaidId } });
      }
      const next = {
        ...current,
        nodes: [...base, ...added],
        edges: [...current.edges, ...plan.edges],
        mermaidIdCounters: counters,
      };
      return next.continuousLayout ? applyDiagramElkLayout(next) : next;
    });
    get().setActiveDiagramSelection({ diagramPath: path, nodeIds: plan.rootIds, ...noEditing() });
    return outcomeOf(plan);
  };

  const pasteIntoMindMap = (
    path: string[],
    parentId: string | null | undefined,
    clip: NodeClipboardPayload,
    anchor: Point
  ): NodeClipPasteOutcome | null => {
    const mm = resolveMindMapByPath(get().nodes, path);
    if (!mm || mm.doc.mode === 'reading') return null;
    const plan = planMindMapPaste(clip);
    if (plan.nodes.length === 0) return outcomeOf(plan);
    const parent = parentId && mm.doc.nodes.some((n) => n.id === parentId) ? parentId : null;
    get().updateMindMapDocument(path, (doc) => applyMindMapPaste(doc, plan, parent, anchor));
    get().setActiveMindMapSelection({
      mindmapPath: path,
      nodeIds: plan.rootIds,
      summaryIds: [],
      boundaryIds: [],
      ...noEditing(),
    });
    return outcomeOf(plan);
  };

  return {
    pasteNodeClip: (
      scope: NodeClipScope,
      clip: NodeClipboardPayload,
      anchor: Point,
      options: CanvasPasteOptions = {}
    ): NodeClipPasteOutcome | null => {
      switch (scope.kind) {
        case 'page':
          return pasteIntoPage(clip, anchor, options);
        case 'diagram':
          return pasteIntoDiagram(scope.path, clip, anchor, options);
        case 'mindmap':
          return pasteIntoMindMap(scope.path, scope.parentId, clip, anchor);
        case 'local':
          return null; // component-state scope: pasted by the controller through its adapter
      }
    },
  };
};
