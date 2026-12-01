import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import {
  createStandaloneMindMapPayload,
  computeMindMapSummaryBounds,
  computeMindMapBoundaryBounds,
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

    // Single sibling cannot create a Summary
    expect(store.addMindMapSummary([mmId], [s1], 'Invalid')).toBeNull();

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

    // Add title and custom Style to Boundary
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
});
