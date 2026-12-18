/**
 * AI chat - what a response changed on the canvas (spec #249, #269)
 * Path: src/ai/chat/canvasChanges.ts
 *
 * Each tool batch is measured by comparing the store's objects and Connectors before and after
 * it (`diffCanvas`), so every tool is covered, side effects included (deleting a Shape also
 * deletes its Connectors). Changes inside a Diagram or MindMap count as a change of that object.
 * `responseChanges` folds the batches of one response into one net list.
 */
import { objectName, type CanvasToolStore } from '../../canvasTools/index.ts';
import type { ChatEvent } from './types.ts';

/** An object or Connector a response touched, as it was last seen (deleted ones: before deletion). */
export interface ChangedObject {
  id: string;
  kind: 'object' | 'connector';
  /** The object's node type (shape, text, frame, diagram, …); unset for a Connector. */
  type?: string;
  /** Its name as the canvas shows it (`objectName`: Frame / Diagram title, else text), or the Connector label. */
  name?: string;
}

export interface CanvasChanges {
  created: ChangedObject[];
  modified: ChangedObject[];
  deleted: ChangedObject[];
}

type CanvasState = ReturnType<CanvasToolStore['getState']>;
type Snapshot = Pick<CanvasState, 'nodes' | 'edges'>;

/** The parts of the store a batch can change, captured before the batch runs. */
export function snapshotCanvas(store: CanvasToolStore): Snapshot {
  const { nodes, edges } = store.getState();
  return { nodes, edges };
}

/** What changed between two snapshots (the store keeps objects immutable, so unchanged ones are the same reference). */
export function diffCanvas(before: Snapshot, after: Snapshot): CanvasChanges {
  const changes: CanvasChanges = { created: [], modified: [], deleted: [] };
  const compare = <T extends { id: string }>(
    was: Record<string, T>,
    now: Record<string, T>,
    describe: (item: T) => ChangedObject,
  ) => {
    for (const [id, item] of Object.entries(now)) {
      const old = was[id];
      if (!old) changes.created.push(describe(item));
      else if (old !== item && JSON.stringify(old) !== JSON.stringify(item)) changes.modified.push(describe(item));
    }
    for (const [id, item] of Object.entries(was)) if (!now[id]) changes.deleted.push(describe(item));
  };
  compare(before.nodes, after.nodes, describeNode);
  compare(before.edges, after.edges, describeConnector);
  return changes;
}

type Batch = Extract<ChatEvent, { type: 'toolBatch' }>;

/**
 * The net changes of one response's batches: an object created and later changed is listed as
 * created (as last seen); created and later deleted is not listed; changed and later deleted is
 * listed as deleted. Order: first change.
 */
export function responseChanges(batches: readonly Batch[]): CanvasChanges {
  const net = new Map<string, { change: keyof CanvasChanges; object: ChangedObject }>();
  for (const { changes } of batches) {
    if (!changes) continue;
    for (const object of changes.created) net.set(key(object), { change: 'created', object });
    for (const object of changes.modified) {
      const earlier = net.get(key(object));
      net.set(key(object), { change: earlier?.change === 'created' ? 'created' : 'modified', object });
    }
    for (const object of changes.deleted) {
      const earlier = net.get(key(object));
      if (earlier?.change === 'created') net.delete(key(object));
      else net.set(key(object), { change: 'deleted', object });
    }
  }
  const result: CanvasChanges = { created: [], modified: [], deleted: [] };
  for (const { change, object } of net.values()) result[change].push(object);
  return result;
}

const key = (object: ChangedObject) => `${object.kind}:${object.id}`;

function describeNode(node: CanvasState['nodes'][string]): ChangedObject {
  const name = objectName(node);
  return withoutUndefined({ id: node.id, kind: 'object', type: node.type, name });
}

function describeConnector(edge: CanvasState['edges'][string]): ChangedObject {
  const name = textOf(edge.data?.label) ?? textOf(edge.label);
  return withoutUndefined({ id: edge.id, kind: 'connector', name });
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function withoutUndefined(object: ChangedObject): ChangedObject {
  return Object.fromEntries(Object.entries(object).filter(([, v]) => v !== undefined)) as unknown as ChangedObject;
}

/**
 * The locked objects that made this response's batches fail (each failed batch was rolled back,
 * so nothing in it changed). Order: first refusal; each object once.
 */
export function lockRefusals(batches: readonly Batch[]): ChangedObject[] {
  const seen = new Map<string, ChangedObject>();
  for (const { result } of batches) {
    for (const call of result.results) {
      if (call.status !== 'error' || !call.locked || seen.has(call.locked.id)) continue;
      seen.set(call.locked.id, withoutUndefined({ kind: 'object', ...call.locked }));
    }
  }
  return [...seen.values()];
}
