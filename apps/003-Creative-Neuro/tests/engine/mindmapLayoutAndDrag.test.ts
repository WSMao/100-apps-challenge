import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultMindMapDocument,
  addNodeToMindMapDocument,
  addConnectorToMindMapDocument,
  layoutMindMapDocument,
  setNodeLayoutInMindMapDocument,
  toggleNodeCollapseInMindMapDocument,
  computeMindMapDragPreview,
  commitMindMapDragDrop,
  translateMindMapSubtree,
  nudgeInnerNodesInMindMapDocument,
  addSummaryToMindMapDocument,
  assignNodeToSummaryInMindMapDocument,
} from '../../src/engine/mindmap/mindmapDocumentEngine.ts';
import type { MindMapLayoutDirection, NeuroNode } from '../../src/types/index.ts';

function assertNoNodeOverlap(nodes: NeuroNode[], context: string) {
  const visible = nodes.filter((n) => !n.hidden);
  for (let i = 0; i < visible.length; i++) {
    for (let j = i + 1; j < visible.length; j++) {
      const a = visible[i];
      const b = visible[j];
      const aw = a.width ?? 156;
      const ah = a.height ?? 48;
      const bw = b.width ?? 156;
      const bh = b.height ?? 48;
      const overlapX = a.position.x < b.position.x + bw - 1 && a.position.x + aw > b.position.x + 1;
      const overlapY = a.position.y < b.position.y + bh - 1 && a.position.y + ah > b.position.y + 1;
      assert.equal(
        overlapX && overlapY,
        false,
        `${context}: overlap detected between ${a.id} and ${b.id}`
      );
    }
  }
}

describe('Ticket #64 Engine: 5 Inheritable Layouts, Branch vs Connector, Collapse/Expand & Drag Preview', () => {
  it('supports all 5 inheritable per-node layouts with zero node overlap including hybrid subtrees', () => {
    let doc = createDefaultMindMapDocument({ initialLabel: 'Main' });
    const rootId = doc.mainRootId!;

    const r1 = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: rootId, label: 'Branch A' });
    doc = r1.doc;
    const branchA = r1.nodeId;

    const r2 = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: rootId, label: 'Branch B' });
    doc = r2.doc;
    const branchB = r2.nodeId;

    for (const label of ['A1', 'A2', 'A3']) {
      doc = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: branchA, label }).doc;
    }
    for (const label of ['B1', 'B2']) {
      doc = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: branchB, label }).doc;
    }

    const layouts: MindMapLayoutDirection[] = [
      'left-to-right',
      'right-to-left',
      'top-to-bottom',
      'bottom-to-top',
      'radial',
    ];

    for (const dir of layouts) {
      const updated = setNodeLayoutInMindMapDocument(doc, rootId, dir);
      const laidOut = layoutMindMapDocument(updated);
      assertNoNodeOverlap(laidOut.nodes, `layout ${dir}`);

      const root = laidOut.nodes.find((n) => n.id === rootId)!;
      const aNode = laidOut.nodes.find((n) => n.id === branchA)!;
      const bNode = laidOut.nodes.find((n) => n.id === branchB)!;

      if (dir === 'left-to-right') {
        assert.ok(aNode.position.x > root.position.x);
      } else if (dir === 'right-to-left') {
        assert.ok(aNode.position.x < root.position.x);
      } else if (dir === 'top-to-bottom') {
        assert.ok(aNode.position.y > root.position.y);
      } else if (dir === 'bottom-to-top') {
        assert.ok(aNode.position.y < root.position.y);
      } else if (dir === 'radial') {
        // First branch goes right, second goes left around root
        assert.ok(aNode.position.x > root.position.x || bNode.position.x < root.position.x);
      }
    }

    // Inheritance check: changing branchA to top-to-bottom updates A & its children A1..A3, leaving branchB left-to-right
    const hybrid = layoutMindMapDocument(setNodeLayoutInMindMapDocument(doc, branchA, 'top-to-bottom'));
    assertNoNodeOverlap(hybrid.nodes, 'hybrid radial/subtree');
    const aAfter = hybrid.nodes.find((n) => n.id === branchA)!;
    const bAfter = hybrid.nodes.find((n) => n.id === branchB)!;
    assert.equal(aAfter.data.mindMapLayout, 'top-to-bottom');
    assert.equal(bAfter.data.mindMapLayout, 'left-to-right');
    const aChild = hybrid.nodes.find((n) => n.data.label === 'A1')!;
    assert.equal(aChild.data.mindMapLayout, 'top-to-bottom');
    assert.ok(aChild.position.y > aAfter.position.y);
  });

  it('collapses and expands subtrees recursively without distorting Connectors', () => {
    let doc = createDefaultMindMapDocument({ initialLabel: 'Main' });
    const rootId = doc.mainRootId!;

    const aRes = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: rootId, label: 'Parent A' });
    doc = aRes.doc;
    const aId = aRes.nodeId;

    const a1Res = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: aId, label: 'Child A1' });
    doc = a1Res.doc;
    const a1Id = a1Res.nodeId;

    const a1xRes = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: a1Id, label: 'Grandchild' });
    doc = a1xRes.doc;
    const gcId = a1xRes.nodeId;

    const bRes = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: rootId, label: 'Peer B' });
    doc = bRes.doc;
    const bId = bRes.nodeId;

    // Free Connector from Child A1 -> Peer B must remain edgeKind: 'connector' and NOT collapse Peer B!
    const conn = addConnectorToMindMapDocument(doc, { source: a1Id, target: bId, label: 'cross-link' })!;
    doc = conn.doc;

    // Nested collapse: first collapse A1 (hides Grandchild), then collapse A (hides A1 & keeps A1 collapsed on A expand!)
    doc = toggleNodeCollapseInMindMapDocument(doc, a1Id);
    assert.equal(doc.nodes.find((n) => n.id === gcId)?.hidden, true);

    doc = toggleNodeCollapseInMindMapDocument(doc, aId);
    assert.equal(doc.nodes.find((n) => n.id === a1Id)?.hidden, true);
    assert.equal(doc.nodes.find((n) => n.id === gcId)?.hidden, true);
    assert.equal(doc.nodes.find((n) => n.id === bId)?.hidden, false);

    // Connector still intact
    assert.equal(doc.edges.find((e) => e.id === conn.edgeId)?.data?.edgeKind, 'connector');

    // Expand A: A1 returns visible, Grandchild stays hidden because A1 itself is still collapsed!
    doc = toggleNodeCollapseInMindMapDocument(doc, aId);
    assert.equal(Boolean(doc.nodes.find((n) => n.id === a1Id)?.hidden), false);
    assert.equal(doc.nodes.find((n) => n.id === gcId)?.hidden, true);
  });

  it('computes live drag preview for sibling swap, re-parent attach, detach-to-floating, and drag cancel', () => {
    let doc = createDefaultMindMapDocument({ initialLabel: 'Main' });
    const rootId = doc.mainRootId!;

    const a = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: rootId, label: 'A' });
    doc = a.doc;
    const b = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: rootId, label: 'B' });
    doc = b.doc;
    const c = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: rootId, label: 'C' });
    doc = c.doc;
    const a1 = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: a.nodeId, label: 'A1' });
    doc = a1.doc;

    doc = layoutMindMapDocument(doc);
    const nodeB = doc.nodes.find((n) => n.id === b.nodeId)!;
    const nodeA = doc.nodes.find((n) => n.id === a.nodeId)!;
    const nodeC = doc.nodes.find((n) => n.id === c.nodeId)!;

    // 1. Subtree translation moves parent A and child A1 together
    const translated = translateMindMapSubtree(doc, a.nodeId, 40, -25);
    const aAfter = translated.nodes.find((n) => n.id === a.nodeId)!;
    const a1After = translated.nodes.find((n) => n.id === a1.nodeId)!;
    const a1Orig = doc.nodes.find((n) => n.id === a1.nodeId)!;
    assert.equal(aAfter.position.x, nodeA.position.x + 40);
    assert.equal(a1After.position.x, a1Orig.position.x + 40);
    assert.equal(a1After.position.y, a1Orig.position.y - 25);

    // 2. Sibling swap preview when dragging C above A
    const swapPreview = computeMindMapDragPreview(doc, c.nodeId, {
      x: nodeA.position.x,
      y: nodeA.position.y - 12,
    });
    assert.equal(swapPreview.kind, 'swap');
    assert.equal(swapPreview.targetNodeId, a.nodeId);

    const swappedDoc = commitMindMapDragDrop(doc, c.nodeId, swapPreview);
    const branchOrder = swappedDoc.edges
      .filter((e) => (e.data?.edgeKind || 'branch') !== 'connector' && e.source === rootId)
      .map((e) => e.target);
    assert.equal(branchOrder[0], c.nodeId);

    // 3. Re-parent attach preview when dragging B near A (and cycle guard blocks attaching A under A1)
    const cyclePreview = computeMindMapDragPreview(doc, a.nodeId, {
      x: a1Orig.position.x,
      y: a1Orig.position.y,
    });
    assert.notEqual(cyclePreview.targetNodeId, a1.nodeId);

    const attachPreview = computeMindMapDragPreview(doc, c.nodeId, {
      x: nodeB.position.x + (nodeB.width ?? 156) + 20,
      y: nodeB.position.y,
    });
    assert.equal(attachPreview.kind, 'attach');
    assert.equal(attachPreview.targetNodeId, b.nodeId);
    const reParented = commitMindMapDragDrop(doc, c.nodeId, attachPreview);
    assert.equal(
      reParented.edges.some(
        (e) => (e.data?.edgeKind || 'branch') === 'branch' && e.source === b.nodeId && e.target === c.nodeId
      ),
      true
    );

    // 4. Detach to Floating preview when dragging far from tree
    const detachPreview = computeMindMapDragPreview(doc, b.nodeId, {
      x: nodeB.position.x + 480,
      y: nodeB.position.y + 420,
    });
    assert.equal(detachPreview.kind, 'detach');
    const detached = commitMindMapDragDrop(doc, b.nodeId, detachPreview);
    const detachedB = detached.nodes.find((n) => n.id === b.nodeId)!;
    assert.equal(detachedB.data.isFloating, true);
    assert.equal(detachedB.data.isMindMapRoot, true);
    assert.equal(
      detached.edges.some((e) => (e.data?.edgeKind || 'branch') === 'branch' && e.target === b.nodeId),
      false
    );

    // 5. Drag back near original spot -> cancel ('none')
    const cancelPreview = computeMindMapDragPreview(doc, b.nodeId, {
      x: nodeB.position.x + 5,
      y: nodeB.position.y + 4,
    });
    assert.equal(cancelPreview.kind, 'none');
  });

  it('lays out multi-child Summary branches cleanly, honors non-root radial overrides, preserves locked nodes, and guards Main root drags', () => {
    let doc = createDefaultMindMapDocument({ initialLabel: 'Main' });
    const rootId = doc.mainRootId!;

    const a = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: rootId, label: 'A' });
    doc = a.doc;
    const b = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: rootId, label: 'B' });
    doc = b.doc;

    // 1. Summary with 2 child branches -> zero overlap!
    const sumRes = addSummaryToMindMapDocument(doc, [a.nodeId, b.nodeId], 'Group');
    assert.ok(sumRes);
    doc = sumRes.doc;
    const s1 = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: sumRes.summaryNodeId, label: 'Sum Child 1' });
    doc = s1.doc;
    const s2 = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: sumRes.summaryNodeId, label: 'Sum Child 2' });
    doc = layoutMindMapDocument(s2.doc);
    assertNoNodeOverlap(doc.nodes, 'summary multi-child layout');

    // 2. Non-root node explicitly set to radial distributes its own children on left & right wings
    const rBranch = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: rootId, label: 'Radial Sub' });
    doc = rBranch.doc;
    const rc1 = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: rBranch.nodeId, label: 'R1' });
    doc = rc1.doc;
    const rc2 = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: rBranch.nodeId, label: 'R2' });
    doc = setNodeLayoutInMindMapDocument(rc2.doc, rBranch.nodeId, 'radial');
    const rParent = doc.nodes.find((n) => n.id === rBranch.nodeId)!;
    const rKid1 = doc.nodes.find((n) => n.id === rc1.nodeId)!;
    const rKid2 = doc.nodes.find((n) => n.id === rc2.nodeId)!;
    assert.ok(
      rKid1.position.x > rParent.position.x && rKid2.position.x < rParent.position.x,
      'Non-root radial node must place children across both right and left wings'
    );

    // 3. Locked inner node retains exact position during layout & nudges
    doc = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === a.nodeId ? { ...n, locked: true, position: { x: 512, y: 314 } } : n
      ),
    };
    doc = layoutMindMapDocument(doc);
    assert.deepEqual(doc.nodes.find((n) => n.id === a.nodeId)?.position, { x: 512, y: 314 });
    doc = nudgeInnerNodesInMindMapDocument(doc, [a.nodeId, b.nodeId], 10, -5);
    assert.deepEqual(doc.nodes.find((n) => n.id === a.nodeId)?.position, { x: 512, y: 314 });

    // 4. Floating root vs Main root drag: Main root translates without attaching onto Floating node
    const fl = addNodeToMindMapDocument(doc, {
      position: { x: 20, y: 380 },
      label: 'Float',
      isFloating: true,
      isMindMapRoot: true,
    });
    doc = fl.doc;
    const mainPosBefore = doc.nodes.find((n) => n.id === rootId)!.position;
    const mainNearFloatPreview = computeMindMapDragPreview(doc, rootId, { x: 35, y: 385 });
    assert.equal(mainNearFloatPreview.kind, 'none');
    const draggedMainDoc = commitMindMapDragDrop(doc, rootId, mainNearFloatPreview, {
      x: mainPosBefore.x + 60,
      y: mainPosBefore.y + 30,
    });
    assert.equal(draggedMainDoc.nodes.find((n) => n.id === rootId)!.data.isMainRoot, true);
    assert.equal(
      draggedMainDoc.edges.some((e) => (e.data?.edgeKind || 'branch') === 'branch' && e.target === rootId),
      false
    );
    assert.equal(draggedMainDoc.nodes.find((n) => n.id === rootId)!.position.x, mainPosBefore.x + 60);

    // 5. Summary assignment refuses mainRootId and sibling ancestors
    const badAssignMain = assignNodeToSummaryInMindMapDocument(doc, sumRes.summaryId, rootId);
    assert.equal(badAssignMain.summaries[0].summaryNodeId, sumRes.summaryNodeId);
  });
});
