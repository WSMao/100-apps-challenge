/**
 * Creative-Neuro Store Subsystem - Node Clipboard Slice (#99)
 * Path: src/store/slices/nodeClipboardSlice.ts
 *
 * One store action pastes a node clipboard payload into a Page, a Diagram or a MindMap as ONE
 * atomic transaction (a single `set` => a single Undo step), selecting the pasted objects.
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
  planCanvasPaste,
  planMindMapPaste,
  type NodeClipboardPayload,
  type NodeClipPasteOutcome,
  type NodeClipScope,
} from '../../utils/nodeClipboard.ts';
import type { StoreGet, StoreSet } from './types.ts';

export const createNodeClipboardSlice = (set: StoreSet, get: StoreGet) => ({
  pasteNodeClip: (
    scope: NodeClipScope,
    clip: NodeClipboardPayload,
    anchor: Point
  ): NodeClipPasteOutcome | null => {
    const state = get();
    if (scope.kind === 'local') return null; // component-state scope: pasted by the controller through its adapter

    // ---- Page --------------------------------------------------------------------------------
    if (scope.kind === 'page') {
      const page = state.pages[state.activePageId];
      if (!page) return null;
      const existing = page.nodeIds
        .map((id) => state.nodes[id])
        .filter((n): n is NeuroNode => Boolean(n));
      const plan = planCanvasPaste(clip, { kind: 'page' }, anchor, existing);
      const outcome: NodeClipPasteOutcome = {
        nodeIds: plan.rootIds,
        pastedCount: plan.nodes.length,
        skipped: plan.skipped,
      };
      if (plan.nodes.length === 0) return outcome;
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
        p.updatedAt = Date.now();
        s.project.updatedAt = Date.now();
        s.selectedNodeIds = plan.rootIds;
        s.selectedEdgeIds = [];
        s.activeDiagramSelection = null;
        s.activeMindMapSelection = null;
      });
      return outcome;
    }

    // ---- Diagram -----------------------------------------------------------------------------
    if (scope.kind === 'diagram') {
      const resolved = resolveDiagramByPath(state.nodes, scope.path);
      if (!resolved || resolved.doc.mode === 'reading') return null;
      const doc = resolved.doc;
      const plan = planCanvasPaste(
        clip,
        {
          kind: 'diagram',
          pureMermaidType: doc.pureMermaidMode ? doc.mermaidType || 'flowchart' : null,
        },
        anchor,
        doc.nodes
      );
      const outcome: NodeClipPasteOutcome = {
        nodeIds: plan.rootIds,
        pastedCount: plan.nodes.length,
        skipped: plan.skipped,
      };
      if (plan.nodes.length === 0) return outcome;

      get().updateDiagramDocument(scope.path, (current) => {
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
      get().setActiveDiagramSelection({
        diagramPath: scope.path,
        nodeIds: plan.rootIds,
        edgeIds: [],
        editingItemId: null,
        editingInitialValue: null,
      });
      return outcome;
    }

    // ---- MindMap -----------------------------------------------------------------------------
    const mm = resolveMindMapByPath(state.nodes, scope.path);
    if (!mm || mm.doc.mode === 'reading') return null;
    const plan = planMindMapPaste(clip);
    const outcome: NodeClipPasteOutcome = {
      nodeIds: plan.rootIds,
      pastedCount: plan.nodes.length,
      skipped: plan.skipped,
    };
    if (plan.nodes.length === 0) return outcome;
    const parentId =
      scope.parentId && mm.doc.nodes.some((n) => n.id === scope.parentId) ? scope.parentId : null;
    get().updateMindMapDocument(scope.path, (doc) => applyMindMapPaste(doc, plan, parentId, anchor));
    get().setActiveMindMapSelection({
      mindmapPath: scope.path,
      nodeIds: plan.rootIds,
      edgeIds: [],
      summaryIds: [],
      boundaryIds: [],
      editingItemId: null,
      editingInitialValue: null,
    });
    return outcome;
  },
});
