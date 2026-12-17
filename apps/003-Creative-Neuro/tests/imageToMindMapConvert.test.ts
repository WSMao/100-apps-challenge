/**
 * #307 - Recognition result to MindMap, and the "auto" choice (spec #253).
 * Public seams: `recognitionToMindMap` (pure), `runImageConversion` + `confirmImageConversion` with a fake recognizer,
 * `recognitionPrompt` / `recognitionSchemaFor` (the request), `CONVERT_TARGETS` (the menu).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { confirmImageConversion, getConversionJob, recognitionToMindMap, runImageConversion } from '../src/imageToGraphic/index.ts';
import { recognitionPrompt, recognitionSchemaFor, NotADiagramError, type ImageRecognition, type ImageRecognizer, type RecognitionRequest } from '../src/ai/recognition/index.ts';
import { CONVERT_TARGETS } from '../src/components/imageToGraphic/ConvertImageMenuItems.tsx';
import { validateMindMapMermaidSyntax } from '../src/engine/mindmap/mindmapMermaidSync.ts';
import type { MindMapDocument, NeuroNode } from '../src/types/index.ts';

const store = useProjectStore;
const mm = (over: Partial<ImageRecognition> = {}): ImageRecognition => ({ kind: 'mindmap', direction: 'LR', nodes: [], edges: [], groups: [], ...over });

// Listed out of order on purpose: `order` decides, not the list.
const MAP = mm({
  nodes: [
    { id: 'b2', text: '分支 B2', shape: 'other', parentId: 'b', order: 1 },
    { id: 'root', text: '中心主題', shape: 'other' },
    { id: 'b', text: 'Branch B', shape: 'other', parentId: 'root', order: 1 },
    { id: 'a', text: 'Branch A', shape: 'other', parentId: 'root', order: 0 },
    { id: 'b1', text: 'B1', shape: 'other', parentId: 'b', order: 0 },
  ],
});

const labelOf = (doc: MindMapDocument, id: string) => doc.nodes.find((n) => n.id === id)?.data.label;
const childrenOf = (doc: MindMapDocument, id: string) => doc.edges.filter((e) => e.source === id).map((e) => labelOf(doc, e.target));

describe('#307 recognitionToMindMap', () => {
  it('makes the central topic, the levels and the sibling order from parentId and order', () => {
    const { document } = recognitionToMindMap(MAP, { idPrefix: 't' });
    expect(labelOf(document, document.mainRootId!)).toBe('中心主題');
    expect(document.nodes).toHaveLength(5);
    expect(childrenOf(document, document.mainRootId!)).toEqual(['Branch A', 'Branch B']);
    const b = document.nodes.find((n) => n.data.label === 'Branch B')!;
    expect(childrenOf(document, b.id)).toEqual(['B1', '分支 B2']);
    expect(document.edges.every((e) => e.data?.edgeKind === 'branch')).toBe(true);
    expect(document.nodes.filter((n) => n.data.isMindMapRoot)).toHaveLength(1);
  });

  it('keeps list order for equal or missing order, and lays nodes out without overlap', () => {
    const { document } = recognitionToMindMap(
      mm({ nodes: [{ id: 'r', text: 'R', shape: 'other' }, { id: 'x', text: 'X', shape: 'other', parentId: 'r' }, { id: 'y', text: 'Y', shape: 'other', parentId: 'r' }] }),
      { idPrefix: 't' }
    );
    expect(childrenOf(document, document.mainRootId!)).toEqual(['X', 'Y']);
    const boxes = document.nodes.map((n: NeuroNode) => ({ x: n.position.x, y: n.position.y, w: n.width ?? 0, h: n.height ?? 0 }));
    for (const [i, p] of boxes.entries())
      for (const q of boxes.slice(i + 1)) expect(p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h).toBe(false);
  });

  it('uses the direction, turns Mermaid sync on and writes valid mindmap Mermaid', () => {
    const { document } = recognitionToMindMap({ ...MAP, direction: 'RL' }, { idPrefix: 't' });
    expect(document.defaultLayout).toBe('right-to-left');
    expect(document.mermaidSyncEnabled).toBe(true);
    expect(document.mermaidCode.startsWith('mindmap')).toBe(true);
    expect(document.mermaidCode).toContain('Branch A');
    expect(validateMindMapMermaidSyntax(document.mermaidCode).valid).toBe(true);
  });

  it('picks the biggest tree as the center and hangs strays and cycles under it, saying so', () => {
    const { document, skipped } = recognitionToMindMap(
      mm({
        nodes: [
          { id: 'lone', text: 'Lone', shape: 'other' },
          { id: 'r', text: 'Center', shape: 'other' },
          { id: 'c', text: 'C', shape: 'other', parentId: 'r' },
          { id: 'p', text: 'P', shape: 'other', parentId: 'q' },
          { id: 'q', text: 'Q', shape: 'other', parentId: 'p' },
          { id: 'dup', text: 'D1', shape: 'other', parentId: 'r' },
          { id: 'dup', text: 'D2', shape: 'other', parentId: 'r' },
          { id: 'ghost', text: 'G', shape: 'other', parentId: 'nowhere' },
        ],
      }),
      { idPrefix: 't' }
    );
    expect(labelOf(document, document.mainRootId!)).toBe('Center');
    expect(document.nodes).toHaveLength(7);
    expect(childrenOf(document, document.mainRootId!)).toEqual(['C', 'D1', 'Lone', 'G', 'P']);
    expect(document.edges.filter((e) => e.target === document.nodes.find((n) => n.data.label === 'Q')!.id).map((e) => labelOf(document, e.source))).toEqual(['P']);
    expect(skipped.length).toBeGreaterThanOrEqual(3);
  });

  it('is deterministic for the same input and prefix, and an empty result gives a lone central topic', () => {
    expect(recognitionToMindMap(MAP, { idPrefix: 'x' }).document).toEqual(recognitionToMindMap(MAP, { idPrefix: 'x' }).document);
    const empty = recognitionToMindMap(mm(), { idPrefix: 'x' });
    expect(empty.document.nodes).toHaveLength(1);
    expect(empty.skipped).toHaveLength(1);
  });
});

describe('#307 the request differs between a chosen kind and auto', () => {
  it('asks for the chosen kind only, and lets the model fill the kind for auto', () => {
    expect(recognitionPrompt('mindmap')).toContain('mind map');
    expect(recognitionPrompt('mindmap')).not.toContain('Decide whether');
    expect(recognitionPrompt('auto')).toContain('Decide whether');
    const kinds = (t: 'diagram' | 'mindmap' | 'auto') => (recognitionSchemaFor(t) as any).properties.kind.enum;
    expect(kinds('mindmap')).toEqual(['mindmap', 'unknown']);
    expect(kinds('auto')).toEqual(['diagram', 'mindmap', 'unknown']);
  });

  it('the menu offers Diagram, MindMap and auto', () => {
    expect(CONVERT_TARGETS.map((t) => [t.target, t.testId])).toEqual([
      ['diagram', 'context-convert-image-diagram'],
      ['mindmap', 'context-convert-image-mindmap'],
      ['auto', 'context-convert-image-auto'],
    ]);
  });
});

function fake(result: ImageRecognition | Error) {
  const asked: RecognitionRequest[] = [];
  const recognizer: ImageRecognizer = {
    async recognize(request) {
      asked.push(request);
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return { recognizer, asked };
}
const loadImage = async () => ({ mimeType: 'image/png', base64: 'AAAA' });
const DIAGRAM: ImageRecognition = { kind: 'diagram', direction: 'TB', nodes: [{ id: 'a', text: 'A', shape: 'rectangle' }, { id: 'b', text: 'B', shape: 'rectangle' }], edges: [{ from: 'a', to: 'b', directed: true }], groups: [] };

function addImage(): string {
  const id = store.getState().addNode({ type: 'image', position: { x: 200, y: 100 }, width: 300, height: 200, data: { assetId: 'asset-1', naturalWidth: 600, naturalHeight: 400 } } as never);
  store.temporal.getState().clear();
  return id;
}

beforeEach(() => {
  store.getState().resetToSeed();
  store.getState().addPage('Convert');
  store.temporal.getState().clear();
});

describe('#307 converting and confirming MindMaps', () => {
  it('a chosen MindMap converts to a MindMap result, whatever kind the model reports', async () => {
    const id = addImage();
    const { recognizer, asked } = fake(MAP);
    const outcome = await runImageConversion({ store, imageId: id, target: 'mindmap', recognizer, loadImage });
    expect(asked[0].target).toBe('mindmap');
    expect(outcome.status === 'converted' && outcome.result.kind).toBe('mindmap');
  });

  it('auto follows the reported kind: mindmap -> MindMap, diagram -> Diagram', async () => {
    const a = addImage();
    const first = await runImageConversion({ store, imageId: a, target: 'auto', recognizer: fake(MAP).recognizer, loadImage });
    expect(first.status === 'converted' && first.result.kind).toBe('mindmap');
    const b = addImage();
    const second = await runImageConversion({ store, imageId: b, target: 'auto', recognizer: fake(DIAGRAM).recognizer, loadImage });
    expect(second.status === 'converted' && second.result.kind).toBe('diagram');
  });

  it('auto with kind "unknown" fails as not-a-diagram', async () => {
    const id = addImage();
    const outcome = await runImageConversion({ store, imageId: id, target: 'auto', recognizer: fake(mm({ kind: 'unknown' })).recognizer, loadImage });
    expect(outcome.status).toBe('failed');
    expect(getConversionJob(id)?.status).toBe('failed');
    expect(outcome.status === 'failed' && outcome.error).toBeInstanceOf(NotADiagramError);
  });

  it('confirm replaces the Image by a MindMap centered on it, as one Undo step; Undo brings the Image back', async () => {
    const id = addImage();
    const outcome = await runImageConversion({ store, imageId: id, target: 'mindmap', recognizer: fake(MAP).recognizer, loadImage });
    if (outcome.status !== 'converted') throw new Error('not converted');

    const confirmed = confirmImageConversion(store, id, outcome.result);

    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    const object = store.getState().nodes[confirmed.diagramId];
    expect(object.type).toBe('mindmap');
    expect(store.getState().nodes[id]).toBeUndefined();
    expect(object.position.x + (object.width ?? 0) / 2).toBeCloseTo(350, 5);
    expect(object.position.y + (object.height ?? 0) / 2).toBeCloseTo(200, 5);
    const doc = object.data.mindmap as MindMapDocument;
    expect(doc.nodes.map((n) => n.data.label).sort()).toEqual(['B1', 'Branch A', 'Branch B', '中心主題', '分支 B2'].sort());
    expect(store.temporal.getState().pastStates.length).toBe(1);
    expect(getConversionJob(id)).toBeUndefined();
    store.temporal.getState().undo();
    expect(store.getState().nodes[id]).toBeDefined();
    expect(store.getState().nodes[confirmed.diagramId]).toBeUndefined();
  });
});
