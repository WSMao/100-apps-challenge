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
  computeMindMapLiveDragDocument,
  navigateMindMapSelection,
  buildMindMapEdgePath,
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

  it('supports Image nodes as tree branches/parents, enforces layout directional attach sides (incl. radial left/right only), simulates live reflow drag docs, and navigates spatially', () => {
    let doc = createDefaultMindMapDocument({ initialLabel: 'Main' });
    const rootId = doc.mainRootId!;
    const imgNodeRes = addNodeToMindMapDocument(doc, {
      type: 'image',
      position: { x: 40, y: 400 },
      width: 200,
      height: 140,
      label: 'Photo',
      isFloating: true,
      isMindMapRoot: true,
    });
    doc = layoutMindMapDocument(imgNodeRes.doc);
    const rootNode = doc.nodes.find((n) => n.id === rootId)!;
    const rootW = rootNode.width ?? 156;
    const rootH = rootNode.height ?? 48;

    // 1. Left-to-right layout: dragging Image to right of Main attaches; above/below/left does NOT attach
    const attachRight = computeMindMapDragPreview(doc, imgNodeRes.nodeId, {
      x: rootNode.position.x + rootW + 18,
      y: rootNode.position.y + rootH / 2 - 70,
    });
    assert.equal(attachRight.kind, 'attach');
    assert.equal(attachRight.targetNodeId, rootId);

    const rejectTop = computeMindMapDragPreview(doc, imgNodeRes.nodeId, {
      x: rootNode.position.x + rootW / 2 - 100,
      y: rootNode.position.y - 165,
    });
    assert.notEqual(rejectTop.kind, 'attach');

    const rejectBottom = computeMindMapDragPreview(doc, imgNodeRes.nodeId, {
      x: rootNode.position.x + rootW / 2 - 100,
      y: rootNode.position.y + rootH + 22,
    });
    assert.notEqual(rejectBottom.kind, 'attach');

    const rejectLeft = computeMindMapDragPreview(doc, imgNodeRes.nodeId, {
      x: rootNode.position.x - 220,
      y: rootNode.position.y + rootH / 2 - 70,
    });
    assert.notEqual(rejectLeft.kind, 'attach');

    // Commit Image attach & verify Image itself can accept a child attached on its right
    doc = commitMindMapDragDrop(doc, imgNodeRes.nodeId, attachRight);
    assert.equal(
      doc.edges.some((e) => e.source === rootId && e.target === imgNodeRes.nodeId && e.data?.edgeKind === 'branch'),
      true
    );
    const imgInTree = doc.nodes.find((n) => n.id === imgNodeRes.nodeId)!;
    const floatChild = addNodeToMindMapDocument(doc, {
      type: 'shape',
      position: { x: 20, y: 600 },
      label: 'Caption Child',
      isFloating: true,
      isMindMapRoot: true,
    });
    doc = floatChild.doc;
    const attachToImg = computeMindMapDragPreview(doc, floatChild.nodeId, {
      x: imgInTree.position.x + (imgInTree.width ?? 200) + 18,
      y: imgInTree.position.y + (imgInTree.height ?? 140) / 2 - 24,
    });
    assert.equal(attachToImg.kind, 'attach');
    assert.equal(attachToImg.targetNodeId, imgNodeRes.nodeId);

    // 2. Radial layout accepts left & right sides ONLY (rejects top & bottom)
    let radialDoc = createDefaultMindMapDocument({ initialLabel: 'RadialMain' });
    const radRootId = radialDoc.mainRootId!;
    radialDoc = setNodeLayoutInMindMapDocument(radialDoc, radRootId, 'radial');
    const radFloat = addNodeToMindMapDocument(radialDoc, {
      type: 'shape',
      position: { x: 20, y: 500 },
      label: 'RF',
      isFloating: true,
      isMindMapRoot: true,
    });
    radialDoc = layoutMindMapDocument(radFloat.doc);
    const radRoot = radialDoc.nodes.find((n) => n.id === radRootId)!;
    assert.equal(
      computeMindMapDragPreview(radialDoc, radFloat.nodeId, {
        x: radRoot.position.x + (radRoot.width ?? 156) + 20,
        y: radRoot.position.y,
      }).kind,
      'attach'
    );
    assert.equal(
      computeMindMapDragPreview(radialDoc, radFloat.nodeId, {
        x: radRoot.position.x - 176,
        y: radRoot.position.y,
      }).kind,
      'attach'
    );
    assert.notEqual(
      computeMindMapDragPreview(radialDoc, radFloat.nodeId, {
        x: radRoot.position.x,
        y: radRoot.position.y - 72,
      }).kind,
      'attach'
    );
    assert.notEqual(
      computeMindMapDragPreview(radialDoc, radFloat.nodeId, {
        x: radRoot.position.x,
        y: radRoot.position.y + (radRoot.height ?? 48) + 24,
      }).kind,
      'attach'
    );

    // 3. Top-to-bottom & Bottom-to-top & Right-to-left directional guards
    for (const [layoutDir, validOffset, invalidOffset] of [
      ['right-to-left', { x: -176, y: 0 }, { x: 176, y: 0 }],
      ['top-to-bottom', { x: 0, y: 70 }, { x: 0, y: -70 }],
      ['bottom-to-top', { x: 0, y: -70 }, { x: 0, y: 70 }],
    ] as const) {
      let d = createDefaultMindMapDocument({ initialLabel: layoutDir });
      const rid = d.mainRootId!;
      d = setNodeLayoutInMindMapDocument(d, rid, layoutDir);
      const fl = addNodeToMindMapDocument(d, {
        type: 'shape',
        position: { x: 0, y: 600 },
        label: 'F',
        isFloating: true,
        isMindMapRoot: true,
      });
      d = layoutMindMapDocument(fl.doc);
      const r = d.nodes.find((n) => n.id === rid)!;
      assert.equal(
        computeMindMapDragPreview(d, fl.nodeId, {
          x: r.position.x + validOffset.x,
          y: r.position.y + validOffset.y,
        }).kind,
        'attach',
        `${layoutDir} must attach on valid direction`
      );
      assert.notEqual(
        computeMindMapDragPreview(d, fl.nodeId, {
          x: r.position.x + invalidOffset.x,
          y: r.position.y + invalidOffset.y,
        }).kind,
        'attach',
        `${layoutDir} must reject opposite direction`
      );
    }

    // 4. Live XMind-style reflow document simulation: swap shifts siblings, detach breaks edge
    let liveDoc = createDefaultMindMapDocument({ initialLabel: 'Main' });
    const lRoot = liveDoc.mainRootId!;
    const c1 = addNodeToMindMapDocument(liveDoc, { position: { x: 0, y: 0 }, parentId: lRoot, label: 'C1' });
    liveDoc = c1.doc;
    const c2 = addNodeToMindMapDocument(liveDoc, { position: { x: 0, y: 0 }, parentId: lRoot, label: 'C2' });
    liveDoc = layoutMindMapDocument(c2.doc);
    const n1 = liveDoc.nodes.find((n) => n.id === c1.nodeId)!;
    const n2 = liveDoc.nodes.find((n) => n.id === c2.nodeId)!;

    const swapPos = { x: n1.position.x, y: n1.position.y - 10 };
    const swapPrev = computeMindMapDragPreview(liveDoc, c2.nodeId, swapPos);
    assert.equal(swapPrev.kind, 'swap');
    const liveSwap = computeMindMapLiveDragDocument(liveDoc, c2.nodeId, swapPrev, swapPos);
    const liveN1 = liveSwap.nodes.find((n) => n.id === c1.nodeId)!;
    const liveN2 = liveSwap.nodes.find((n) => n.id === c2.nodeId)!;
    assert.ok(liveN1.position.y > n1.position.y, 'Non-dragged sibling C1 must shift down in real-time swap preview');
    assert.deepEqual(liveN2.position, swapPos, 'Dragged node C2 tracks pointer position during live preview');

    const detachPos = { x: n2.position.x + 480, y: n2.position.y + 420 };
    const detachPrev = computeMindMapDragPreview(liveDoc, c2.nodeId, detachPos);
    assert.equal(detachPrev.kind, 'detach');
    const liveDetach = computeMindMapLiveDragDocument(liveDoc, c2.nodeId, detachPrev, detachPos);
    assert.equal(
      liveDetach.edges.some((e) => (e.data?.edgeKind || 'branch') === 'branch' && e.target === c2.nodeId),
      false,
      'Detach preview must immediately disconnect incoming branch edge'
    );

    // 5. Physical spatial navigation (Page-consistent geometry rather than topology index)
    let navDoc = createDefaultMindMapDocument({ initialLabel: 'Main' });
    navDoc.autoLayout = false;
    const nmRoot = navDoc.mainRootId!;
    const a = addNodeToMindMapDocument(navDoc, { position: { x: 300, y: 100 }, parentId: nmRoot, label: 'A' });
    navDoc = a.doc;
    const b = addNodeToMindMapDocument(navDoc, { position: { x: 300, y: 200 }, parentId: nmRoot, label: 'B' });
    navDoc = b.doc;
    const c = addNodeToMindMapDocument(navDoc, { position: { x: 300, y: 300 }, parentId: nmRoot, label: 'C' });
    navDoc = c.doc;
    // Physically position a child of A directly to the right of A, and a floating node directly below A? Wait: B is directly below A at (300, 200)
    // Add a child of C positioned physically right next to A at (520, 100) -> ArrowRight from A should pick it physically!
    const nearRight = addNodeToMindMapDocument(navDoc, {
      position: { x: 520, y: 100 },
      parentId: c.nodeId,
      label: 'PhysRightOfA',
    });
    navDoc = nearRight.doc;
    // Also add a child of A placed far away at (520, 380)
    const farChildOfA = addNodeToMindMapDocument(navDoc, {
      position: { x: 520, y: 380 },
      parentId: a.nodeId,
      label: 'FarChildOfA',
    });
    navDoc = farChildOfA.doc;

    assert.equal(
      navigateMindMapSelection(navDoc, a.nodeId, 'ArrowRight'),
      nearRight.nodeId,
      'ArrowRight must pick physically aligned neighbor rather than far topological child'
    );
    assert.equal(navigateMindMapSelection(navDoc, a.nodeId, 'ArrowDown'), b.nodeId);
    assert.equal(navigateMindMapSelection(navDoc, b.nodeId, 'ArrowDown'), c.nodeId);

    // 6. Branch port locking in left-to-right when |dy| > |dx| (many/tall children) vs explicit Connector handles
    const parentBox: NeuroNode = {
      id: 'p',
      type: 'shape',
      position: { x: 100, y: 500 },
      width: 156,
      height: 48,
      data: { label: 'Main', mindMapLayout: 'left-to-right' },
    };
    const farTopChild: NeuroNode = {
      id: 'c_top',
      type: 'image',
      position: { x: 312, y: 40 },
      width: 220,
      height: 160,
      data: { label: 'TopImg' },
    };
    const branchGeom = (buildMindMapEdgePath as any)(parentBox, farTopChild, 'bezier', {
      isBranch: true,
      branchLayout: 'left-to-right',
    });
    assert.equal(
      branchGeom.pathD.startsWith('M 256 524 '),
      true,
      `Branch in left-to-right must exit parent right edge (256, 524) even when |dy|>|dx|, got: ${branchGeom.pathD}`
    );
    assert.equal(
      branchGeom.pathD.endsWith(' 312 120'),
      true,
      `Branch in left-to-right must enter child left edge (312, 120), got: ${branchGeom.pathD}`
    );

    const explicitConnGeom = (buildMindMapEdgePath as any)(parentBox, farTopChild, 'straight', {
      isBranch: false,
      sourceHandle: 'top',
      targetHandle: 'bottom',
    });
    assert.equal(explicitConnGeom.pathD, 'M 178 500 L 422 200');
  });
});
