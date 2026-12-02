import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import {
  createStandaloneMindMapPayload,
  computeMindMapSummaryBounds,
  computeMindMapBoundaryBounds,
  resolveSiblingSpanSelection,
} from '../src/engine/index.ts';

describe('Ticket #66: Summary Brackets & Independent Boundary Objects in MindMap', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('creates Summary bracket over 2+ siblings, adapts on collapse/expand, supports children on Summary Node & deletion', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
    const rootId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;

    const s1 = store.addMindMapChild([mmId], rootId, 'Sibling 1')!;
    const s2 = store.addMindMapChild([mmId], rootId, 'Sibling 2')!;
    const s1Child = store.addMindMapChild([mmId], s1, 'Deep Detail')!;

    // Single node can also create a Summary over itself (+ descendants)
    const singleSummaryId = store.addMindMapSummary([mmId], [s1], 'Single');
    expect(singleSummaryId).toBeTruthy();
    store.deleteMindMapSelection([mmId], { summaryIds: [singleSummaryId!] });

    // Multi-selected 2 siblings create Summary + editable Summary Node
    const summaryId = store.addMindMapSummary([mmId], [s1, s2], 'Key Takeaway');
    expect(summaryId).toBeTruthy();

    let doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const summary = doc.summaries.find((s) => s.id === summaryId)!;
    expect(summary.siblingIds).toEqual([s1, s2]);
    expect(summary.summaryNodeId).toBeTruthy();
    const summaryNode = doc.nodes.find((n) => n.id === summary.summaryNodeId)!;
    expect(summaryNode.data.isSummaryNode).toBe(true);
    expect(summaryNode.data.label).toBe('Key Takeaway');

    // Summary bounds include visible descendant s1Child
    const expandedBounds = computeMindMapSummaryBounds(doc, summary)!;
    const childNode = doc.nodes.find((n) => n.id === s1Child)!;
    expect(expandedBounds.contentMaxX).toBeGreaterThanOrEqual(
      childNode.position.x + (childNode.width ?? 156) - 1
    );

    // Collapsing s1 hides s1Child -> Summary bounds shrink dynamically!
    store.toggleMindMapNodeCollapse([mmId], s1);
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const collapsedBounds = computeMindMapSummaryBounds(doc, doc.summaries[0])!;
    expect(collapsedBounds.contentMaxX).toBeLessThan(expandedBounds.contentMaxX);

    // Re-expand & verify Summary Node can grow its own child branch
    store.toggleMindMapNodeCollapse([mmId], s1);
    const sumChildId = store.addMindMapChild([mmId], summary.summaryNodeId!, 'Action Item');
    expect(sumChildId).toBeTruthy();
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(
      doc.edges.some(
        (e) =>
          e.source === summary.summaryNodeId &&
          e.target === sumChildId &&
          e.data?.edgeKind === 'branch'
      )
    ).toBe(true);

    // Dragging an existing node onto Summary assigns/replaces Summary Node content cleanly
    const externalNoteId = store.addMindMapInnerNode([mmId], {
      type: 'shape',
      position: { x: 120, y: 400 },
      label: 'Existing Insight',
      isFloating: true,
      isMindMapRoot: true,
    })!;
    store.assignNodeToMindMapSummary([mmId], summaryId!, externalNoteId);
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.summaries.find((s) => s.id === summaryId)?.summaryNodeId).toBe(externalNoteId);
    expect(doc.nodes.find((n) => n.id === externalNoteId)?.data.isSummaryNode).toBe(true);

    // Deleting Summary removes the summary & summaryNode cleanly while keeping s1/s2
    store.deleteMindMapSelection([mmId], { summaryIds: [summaryId!] });
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.summaries.length).toBe(0);
    expect(doc.nodes.some((n) => n.id === s1)).toBe(true);
    expect(doc.nodes.some((n) => n.id === s2)).toBe(true);
  });

  it('creates independent Boundary with dashed transparent default, title, Style, adaptive bounds & Connector endpoints', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
    const rootId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;

    const s1 = store.addMindMapChild([mmId], rootId, 'Group A')!;
    const s2 = store.addMindMapChild([mmId], rootId, 'Group B')!;
    const s1Child = store.addMindMapChild([mmId], s1, 'Inner Child')!;
    const outsideNode = store.addMindMapChild([mmId], rootId, 'Outside')!;

    const boundaryId = store.addMindMapBoundary([mmId], [s1, s2])!;
    expect(boundaryId).toBeTruthy();

    let doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const boundary = doc.boundaries.find((b) => b.id === boundaryId)!;
    expect(boundary.style?.borderStyle).toBe('dashed');
    expect(boundary.style?.backgroundColor).toBe('transparent');

    // Boundary bounds wrap siblings AND their visible descendants
    const boundsBeforeCollapse = computeMindMapBoundaryBounds(doc, boundary)!;
    const childNode = doc.nodes.find((n) => n.id === s1Child)!;
    expect(boundsBeforeCollapse.x).toBeLessThan(childNode.position.x);
    expect(boundsBeforeCollapse.x + boundsBeforeCollapse.width).toBeGreaterThan(
      childNode.position.x + (childNode.width ?? 156)
    );

    // Adapts when contained subtree collapses
    store.toggleMindMapNodeCollapse([mmId], s1);
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const boundsCollapsed = computeMindMapBoundaryBounds(doc, doc.boundaries[0])!;
    expect(boundsCollapsed.width).toBeLessThan(boundsBeforeCollapse.width);

    // Add title and custom Style to Boundary (title sits outside, so height must NOT grow)
    const boundsBeforeTitle = computeMindMapBoundaryBounds(doc, doc.boundaries[0])!;
    store.updateMindMapBoundary([mmId], boundaryId, {
      title: 'Core Scope',
      style: {
        backgroundColor: 'rgba(14, 165, 233, 0.1)',
        borderColor: '#0284c7',
        borderStyle: 'dashed',
      },
    });
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const styledBoundary = doc.boundaries.find((b) => b.id === boundaryId)!;
    expect(styledBoundary.title).toBe('Core Scope');
    expect(styledBoundary.style?.borderColor).toBe('#0284c7');
    const boundsWithTitle = computeMindMapBoundaryBounds(doc, styledBoundary)!;
    expect(boundsWithTitle.height).toBe(boundsBeforeTitle.height);

    // Clearing title with empty string or undefined removes title cleanly
    store.updateMindMapBoundary([mmId], boundaryId, { title: '' });
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.boundaries.find((b) => b.id === boundaryId)?.title).toBeUndefined();

    // Boundary itself is connectable via free Connector edge!
    const connId = store.addMindMapConnector([mmId], {
      source: boundaryId,
      target: outsideNode,
      label: 'feeds into',
    });
    expect(connId).toBeTruthy();
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const edge = doc.edges.find((e) => e.id === connId)!;
    expect(edge.data?.edgeKind).toBe('connector');
    expect(edge.source).toBe(boundaryId);
    expect(edge.target).toBe(outsideNode);

    // Deleting Boundary removes Boundary + incident Connector without deleting contained nodes
    store.deleteMindMapSelection([mmId], { boundaryIds: [boundaryId] });
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.boundaries.length).toBe(0);
    expect(doc.edges.some((e) => e.id === connId)).toBe(false);
    expect(doc.nodes.some((n) => n.id === s1)).toBe(true);
    expect(doc.nodes.some((n) => n.id === s2)).toBe(true);
  });

  it('uses modern minimalist square bracket path, resolves cross-depth same-tree nodes via LCA, and updates Summary/Boundary spans on drag', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
    const rootId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
    const a = store.addMindMapChild([mmId], rootId, 'A')!;
    const c = store.addMindMapChild([mmId], rootId, 'C')!;
    const b = store.addMindMapChild([mmId], c, 'B (Deep)')!;
    const d = store.addMindMapChild([mmId], rootId, 'D')!;
    const floating = store.addMindMapInnerNode([mmId], {
      position: { x: 500, y: 500 },
      label: 'Floating',
    })!;

    let doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    // Cross-depth same-tree selection [a, b] resolves to [a, c] under rootId
    const lcaSpan = resolveSiblingSpanSelection(doc, [a, b], 1);
    expect(lcaSpan).toEqual({ parentId: rootId, siblingIds: [a, c] });

    // Cross-tree selection [a, floating] returns null
    expect(resolveSiblingSpanSelection(doc, [a, floating], 1)).toBeNull();

    // Create Summary on single node [a], verify modern square bracket (no 'T' curve)
    const sumId = store.addMindMapSummary([mmId], [a], 'Sum')!;
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const sumBounds1 = computeMindMapSummaryBounds(doc, doc.summaries[0])!;
    expect(sumBounds1.bracketPathD).not.toContain(' T ');
    expect(sumBounds1.bracketPathD).toContain(' L ');

    // Expand Summary span by dragging bottom edge down to cover C and D
    const dNode = doc.nodes.find((n) => n.id === d)!;
    store.updateMindMapSummarySpan([mmId], sumId, {
      x: sumBounds1.contentMinX,
      y: sumBounds1.contentMinY,
      width: sumBounds1.contentMaxX - sumBounds1.contentMinX,
      height: dNode.position.y + (dNode.height ?? 48) - sumBounds1.contentMinY,
    });
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.summaries[0].siblingIds).toEqual([a, c, d]);

    // Create Boundary on [a], then expand to cover [a, c]
    const bndId = store.addMindMapBoundary([mmId], [a], 'Bnd')!;
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const cNode = doc.nodes.find((n) => n.id === c)!;
    const bndBounds1 = computeMindMapBoundaryBounds(doc, doc.boundaries[0])!;
    store.updateMindMapBoundarySpan([mmId], bndId, {
      x: bndBounds1.x,
      y: bndBounds1.y,
      width: bndBounds1.width,
      height: cNode.position.y + (cNode.height ?? 48) - bndBounds1.y,
    });
    store.updateMindMapBoundary([mmId], bndId, {
      title: 'Phase 2',
      titleStyle: { backgroundColor: '#1e293b', color: '#f8fafc' },
    });
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.boundaries[0].siblingIds).toEqual([a, c]);
    expect(doc.boundaries[0].titleStyle).toEqual({
      backgroundColor: '#1e293b',
      color: '#f8fafc',
    });
    // Sibling D (right below C which is inside Boundary with title) must have extra spacing >= 36px
    const cAfterBnd = doc.nodes.find((n) => n.id === c)!;
    const dAfterBnd = doc.nodes.find((n) => n.id === d)!;
    expect(dAfterBnd.position.y - (cAfterBnd.position.y + (cAfterBnd.height ?? 48))).toBeGreaterThanOrEqual(36);
  });
});
