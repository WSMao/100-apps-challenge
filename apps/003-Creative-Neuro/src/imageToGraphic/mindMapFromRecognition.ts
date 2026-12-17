/**
 * Recognition result to MindMap (spec #253, #307). Pure: no store, no network, no clock, no randomness.
 * Path: src/imageToGraphic/mindMapFromRecognition.ts
 *
 * Reads `parentId` and `order` of the nodes (edges, shapes and styles are ignored: a MindMap has its own look,
 * from its theme). The central topic is the top-level topic with the biggest tree; other top-level topics, topics
 * whose parent was not found and topics caught in a loop are hung under it (and listed in `skipped`).
 * The topics are added through the MindMap engine, laid out with its own auto layout, and Mermaid sync is on.
 */
import type { MindMapDocument, MindMapLayoutDirection, NeuroNode } from '../types/index.ts';
import type { ImageRecognition, RecognizedDirection, RecognizedNode } from '../ai/recognition/types.ts';
import { addNodeToMindMapDocument, createDefaultMindMapDocument, layoutMindMapDocument } from '../engine/mindmap/mindmapDocumentEngine.ts';
import { serializeMindMapDocumentToMermaid } from '../engine/mindmap/mindmapMermaidSync.ts';
import { nodeSizeFor } from './diagramFromRecognition.ts';

export interface MindMapFromRecognitionOptions {
  isDark?: boolean;
  /** Prefix of the ids made here (`<prefix>-node-1`, `<prefix>-edge-1`). Default `conv`. Same input and prefix give the same result. */
  idPrefix?: string;
}

export interface MindMapConversion {
  document: MindMapDocument;
  /** What could not be converted as drawn, in words for the developer (not shown to the user). */
  skipped: string[];
}

const LAYOUT: Record<RecognizedDirection, MindMapLayoutDirection> = {
  LR: 'left-to-right',
  RL: 'right-to-left',
  TB: 'top-to-bottom',
  BT: 'bottom-to-top',
};

export function recognitionToMindMap(recognition: ImageRecognition, options: MindMapFromRecognitionOptions = {}): MindMapConversion {
  const { isDark = false, idPrefix = 'conv' } = options;
  const skipped: string[] = [];

  // --- the topics, in the order given, without repeated ids ---------------------------------
  const byId = new Map<string, RecognizedNode>();
  const index = new Map<string, number>();
  for (const item of recognition.nodes) {
    if (byId.has(item.id)) {
      skipped.push(`duplicate node id "${item.id}"`);
      continue;
    }
    index.set(item.id, byId.size);
    byId.set(item.id, item);
  }
  const topics = [...byId.values()];

  // --- the tree: valid parent links only; siblings by `order`, then by list position --------
  const validParent = (t: RecognizedNode) => (t.parentId !== undefined && t.parentId !== t.id && byId.has(t.parentId) ? t.parentId : undefined);
  const children = new Map<string, RecognizedNode[]>();
  for (const t of topics) {
    const parent = validParent(t);
    if (parent) children.set(parent, [...(children.get(parent) ?? []), t]);
  }
  for (const list of children.values()) {
    list.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || index.get(a.id)! - index.get(b.id)!);
  }
  const topLevel = topics.filter((t) => !validParent(t));

  const treeSize = (start: RecognizedNode): number => {
    const seen = new Set<string>();
    const walk = (t: RecognizedNode) => {
      if (seen.has(t.id)) return;
      seen.add(t.id);
      (children.get(t.id) ?? []).forEach(walk);
    };
    walk(start);
    return seen.size;
  };

  // --- the document: central topic first, then depth first ---------------------------------
  const layout = LAYOUT[recognition.direction] ?? 'left-to-right';
  const centerTopic = topLevel.reduce<{ topic: RecognizedNode; size: number } | null>((best, t) => {
    const size = treeSize(t);
    return !best || size > best.size ? { topic: t, size } : best;
  }, null)?.topic;
  const base = createDefaultMindMapDocument({ isDark, initialLabel: centerTopic?.text ?? 'Main Topic' });
  const rootId = `${idPrefix}-node-1`;
  let doc: MindMapDocument = {
    ...base,
    mainRootId: rootId,
    defaultLayout: layout,
    nodes: base.nodes.map((n): NeuroNode => ({
      ...n,
      id: rootId,
      width: Math.max(n.width ?? 0, nodeSizeFor({ text: centerTopic?.text ?? '', shape: 'pill' }).width),
      data: { ...n.data, mindMapLayout: layout },
    })),
  };
  if (!centerTopic) {
    skipped.push('no topics were found; only the central topic was made');
  } else {
    const placed = new Set<string>([centerTopic.id]);
    let count = 1;
    const add = (topic: RecognizedNode, parentId: string) => {
      if (placed.has(topic.id)) return;
      placed.add(topic.id);
      const id = `${idPrefix}-node-${++count}`;
      doc = addNodeToMindMapDocument(doc, {
        id,
        parentId,
        position: { x: 0, y: 0 },
        label: topic.text,
        width: nodeSizeFor({ text: topic.text, shape: 'rounded' }).width,
        isDark,
      }).doc;
      (children.get(topic.id) ?? []).forEach((child) => add(child, id));
    };
    (children.get(centerTopic.id) ?? []).forEach((child) => add(child, rootId));
    // Top-level topics other than the center, then topics only reachable through a loop.
    for (const t of topLevel) {
      if (placed.has(t.id)) continue;
      skipped.push(t.parentId ? `topic "${t.id}" points at a parent that was not found; put under the central topic` : `extra top-level topic "${t.id}" put under the central topic`);
      add(t, rootId);
    }
    for (const t of topics) {
      if (placed.has(t.id)) continue;
      skipped.push(`topic "${t.id}" is part of a loop; put under the central topic`);
      add(t, rootId);
    }
  }

  // --- layout, stable ids, Mermaid ----------------------------------------------------------
  const laidOut = layoutMindMapDocument(
    { ...doc, edges: doc.edges.map((e, i) => ({ ...e, id: `${idPrefix}-edge-${i + 1}` })) },
    { force: true }
  );
  const document: MindMapDocument = { ...laidOut, mermaidSyncEnabled: true, mermaidCode: serializeMindMapDocumentToMermaid(laidOut) };
  return { document, skipped };
}
