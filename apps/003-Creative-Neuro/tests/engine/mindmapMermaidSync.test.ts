import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultMindMapDocument,
  addNodeToMindMapDocument,
  addConnectorToMindMapDocument,
  addSummaryToMindMapDocument,
  addBoundaryToMindMapDocument,
} from '../../src/engine/mindmap/mindmapDocumentEngine.ts';
import {
  validateMindMapMermaidSyntax,
  serializeMindMapDocumentToMermaid,
  importMermaidIntoMindMapDocument,
  reconcileMermaidIntoMindMapDocument,
} from '../../src/engine/mindmap/mindmapMermaidSync.ts';

describe('Ticket #67 Engine: Focus Mode Mermaid Validation, Import & Non-Destructive Bidirectional Sync', () => {
  it('validates strict Mermaid mindmap syntax and rejects malformed inputs cleanly', () => {
    assert.equal(validateMindMapMermaidSyntax('').valid, false);
    assert.equal(validateMindMapMermaidSyntax('flowchart TD\n  A --> B').valid, false);
    assert.equal(validateMindMapMermaidSyntax('mindmap\n  root((Unclosed').valid, false);
    assert.equal(validateMindMapMermaidSyntax('mindmap\n  Root1\n  Root2').valid, false);
    assert.equal(
      validateMindMapMermaidSyntax('mindmap\n  root((Main))\n    Topic A --> Topic B').valid,
      false
    );

    const ok = validateMindMapMermaidSyntax(
      'mindmap\n  root((Architecture))\n    Frontend\n      React\n    Backend'
    );
    assert.equal(ok.valid, true);
  });

  it('non-destructively reconciles Mermaid edits while preserving Image, nested Diagram/MindMap, Boundary, Summary, Floating Node, and Connector', () => {
    let doc = createDefaultMindMapDocument({ initialLabel: 'Main' });
    const rootId = doc.mainRootId!;

    const aRes = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: rootId, label: 'Alpha' });
    doc = aRes.doc;
    const bRes = addNodeToMindMapDocument(doc, { position: { x: 0, y: 0 }, parentId: rootId, label: 'Beta' });
    doc = bRes.doc;

    // Non-Mermaid objects + Connectors + Summary + Boundary + Floating Root
    const imgRes = addNodeToMindMapDocument(doc, {
      type: 'image',
      position: { x: 400, y: 300 },
      label: 'diagram.png',
      data: { src: 'https://example.com/a.png' },
    });
    doc = imgRes.doc;

    const diagRes = addNodeToMindMapDocument(doc, {
      type: 'diagram',
      position: { x: 650, y: 300 },
      label: 'Nested Flow',
    });
    doc = diagRes.doc;

    const nestedMmRes = addNodeToMindMapDocument(doc, {
      type: 'mindmap',
      position: { x: 400, y: 560 },
      label: 'Sub MindMap',
    });
    doc = nestedMmRes.doc;

    const floatRes = addNodeToMindMapDocument(doc, {
      type: 'shape',
      position: { x: 80, y: 500 },
      label: 'Floating Root',
      isFloating: true,
      isMindMapRoot: true,
    });
    doc = floatRes.doc;

    doc = addSummaryToMindMapDocument(doc, [aRes.nodeId, bRes.nodeId], 'AB Summary')!.doc;
    doc = addBoundaryToMindMapDocument(doc, [aRes.nodeId, bRes.nodeId], 'AB Boundary')!.doc;
    const connId = addConnectorToMindMapDocument(doc, {
      source: imgRes.nodeId,
      target: diagRes.nodeId,
      label: 'shows',
    })!.edgeId;
    doc = addConnectorToMindMapDocument(doc, {
      source: imgRes.nodeId,
      target: diagRes.nodeId,
      label: 'shows',
    })!.doc;
    assert.ok(connId);

    // Serialize -> only Main tree is emitted (no image, diagram, nested mindmap, summary, boundary, connector)
    const exportedMmd = serializeMindMapDocumentToMermaid(doc);
    assert.ok(exportedMmd.startsWith('mindmap'));
    assert.ok(exportedMmd.includes('Alpha'));
    assert.ok(exportedMmd.includes('Beta'));
    assert.equal(exportedMmd.includes('diagram.png'), false);
    assert.equal(exportedMmd.includes('Nested Flow'), false);
    assert.equal(exportedMmd.includes('AB Summary'), false);

    // Reconcile edited Mermaid code (adds Gamma under Alpha, keeps Beta, renames Main -> Strategy)
    const editedMmd = [
      'mindmap',
      '  root((Strategy))',
      '    Alpha',
      '      Gamma',
      '    Beta',
    ].join('\n');
    const reconciled = reconcileMermaidIntoMindMapDocument(doc, editedMmd);
    assert.equal(reconciled.ok, true);
    const nextDoc = reconciled.doc;

    // Main tree updated non-destructively (Alpha & Beta kept, Gamma added)
    assert.equal(nextDoc.nodes.find((n) => n.id === rootId)?.data.label, 'Strategy');
    assert.ok(nextDoc.nodes.some((n) => n.data.label === 'Gamma'));

    // Non-Mermaid objects MUST all remain completely intact!
    assert.ok(nextDoc.nodes.some((n) => n.id === imgRes.nodeId && n.type === 'image'));
    assert.ok(nextDoc.nodes.some((n) => n.id === diagRes.nodeId && n.type === 'diagram'));
    assert.ok(nextDoc.nodes.some((n) => n.id === nestedMmRes.nodeId && n.type === 'mindmap'));
    assert.ok(nextDoc.nodes.some((n) => n.id === floatRes.nodeId && n.data.isFloating));
    assert.equal(nextDoc.summaries.length, 1);
    assert.equal(nextDoc.boundaries.length, 1);
    assert.ok(
      nextDoc.edges.some(
        (e) =>
          e.data?.edgeKind === 'connector' &&
          e.source === imgRes.nodeId &&
          e.target === diagRes.nodeId
      )
    );

    // Fresh import preserves valid Mermaid hierarchy
    const imported = importMermaidIntoMindMapDocument(doc, 'mindmap\n  root((Fresh Root))\n    Child X');
    assert.equal(imported.ok, true);
    assert.equal(
      imported.doc.nodes.find((n) => n.id === imported.doc.mainRootId)?.data.label,
      'Fresh Root'
    );
    assert.ok(imported.doc.nodes.some((n) => n.data.label === 'Child X'));
  });

  it('keeps parenthetical labels like Cost (USD), rejects inverted root indents, and preserves IDs/styles when prepending a sibling', () => {
    // 1. Labels with parentheses preceded by space are not treated as ID+shape delimiters
    const parensMmd = 'mindmap\n  root((Budget))\n    Cost (USD)\n    Revenue (EUR)';
    assert.equal(validateMindMapMermaidSyntax(parensMmd).valid, true);

    let doc = createDefaultMindMapDocument({ initialLabel: 'Budget' });
    const costRes = addNodeToMindMapDocument(doc, {
      position: { x: 0, y: 0 },
      parentId: doc.mainRootId!,
      label: 'Cost (USD)',
    });
    doc = {
      ...costRes.doc,
      nodes: costRes.doc.nodes.map((n) =>
        n.id === costRes.nodeId
          ? {
              ...n,
              data: {
                ...n.data,
                backgroundColor: '#ffe4e6',
                mindMapStyleOverrides: ['backgroundColor'],
              },
            }
          : n
      ),
    };
    const serialized = serializeMindMapDocumentToMermaid(doc);
    assert.ok(serialized.includes('Cost (USD)'));

    // Round-trip sync retains full Cost (USD) label
    const roundTrip = reconcileMermaidIntoMindMapDocument(doc, serialized);
    assert.equal(roundTrip.ok, true);
    assert.equal(
      roundTrip.doc.nodes.find((n) => n.id === costRes.nodeId)?.data.label,
      'Cost (USD)'
    );

    // 2. Prepending a sibling in Mermaid preserves Cost (USD)'s original ID and custom backgroundColor!
    const prepended = reconcileMermaidIntoMindMapDocument(
      doc,
      'mindmap\n  root((Budget))\n    Prepended Topic\n    Cost (USD)'
    );
    assert.equal(prepended.ok, true);
    const preservedCost = prepended.doc.nodes.find((n) => n.id === costRes.nodeId);
    assert.ok(preservedCost);
    assert.equal(preservedCost?.data.label, 'Cost (USD)');
    assert.equal(preservedCost?.data.backgroundColor, '#ffe4e6');

    // 3. Inverted indentation where first topic is deeper than later line must be rejected cleanly
    assert.equal(
      validateMindMapMermaidSyntax('mindmap\n    DeeperFirst\n  RootLater').valid,
      false
    );
  });
});
