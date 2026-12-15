/**
 * #255 — Canvas Tools walking skeleton (spec #248): an AI sends a batch of tool calls, the
 * canvas changes through the real store, and each call reports its result.
 * Public seams: `canvasToolDefinitions` and `executeCanvasToolCalls` against the real store.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CreativeNeuroDB, setupAutoSave } from '../src/db/index.ts';
import { ENGLISH_DEFAULT_LABELS, provideDefaultLabels } from '../src/engine/defaultLabels.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { canvasToolDefinitions, canvasTools, executeCanvasToolCalls, type CanvasTool } from '../src/canvasTools/index.ts';

const store = useProjectStore;

function createdNode(batch: ReturnType<typeof executeCanvasToolCalls>, index = 0) {
  const call = batch.results[index];
  if (call.status !== 'ok') throw new Error(`call ${index} failed: ${JSON.stringify(call)}`);
  return store.getState().nodes[call.result.id as string];
}

function activePage() {
  const s = store.getState();
  return s.pages[s.activePageId];
}

describe('#255 canvas tools: create Shape', () => {
  beforeEach(() => {
    store.getState().resetToSeed();
    store.temporal.getState().clear();
  });

  it('creates a rectangle that says Start on the current Page and returns its ID', () => {
    const batch = executeCanvasToolCalls(store, [
      { name: 'create_shape', args: { shape: 'rectangle', text: 'Start' } },
    ]);

    expect(batch.ok).toBe(true);
    const [call] = batch.results;
    expect(call.status).toBe('ok');
    const id = call.status === 'ok' ? (call.result.id as string) : '';
    const node = store.getState().nodes[id];
    expect(node.type).toBe('shape');
    expect(node.data.shapeType).toBe('rectangle');
    expect(node.data.label).toBe('Start');
    expect(activePage().nodeIds).toContain(id);
  });

  it('applies the given position, size and Style', () => {
    const node = createdNode(
      executeCanvasToolCalls(store, [
        {
          name: 'create_shape',
          args: {
            shape: 'diamond',
            text: 'Decide',
            x: 40,
            y: -20,
            width: 200,
            height: 120,
            style: {
              backgroundColor: '#fde68a',
              borderColor: '#b45309',
              borderWidth: 3,
              borderStyle: 'dashed',
              textColor: '#111827',
              fontSize: 18,
              fontWeight: 'bold',
              textAlign: 'left',
              verticalAlign: 'top',
              opacity: 0.5,
            },
          },
        },
      ])
    );

    expect(node.position).toEqual({ x: 40, y: -20 });
    expect([node.width, node.height]).toEqual([200, 120]);
    expect(node.data).toMatchObject({
      shapeType: 'diamond',
      label: 'Decide',
      backgroundColor: '#fde68a',
      borderColor: '#b45309',
      borderWidth: 3,
      borderStyle: 'dashed',
      color: '#111827',
      fontSize: 18,
      fontWeight: 'bold',
      textAlign: 'left',
      verticalAlign: 'top',
      opacity: 0.5,
    });
  });

  describe('unspecified properties match a manually created Shape', () => {
    let restore = () => {};
    afterEach(() => restore());

    it('uses the default name of the interface language and the toolbar defaults', () => {
      restore = provideDefaultLabels(() => ({ ...ENGLISH_DEFAULT_LABELS, newNode: '新節點' }));

      const node = createdNode(executeCanvasToolCalls(store, [{ name: 'create_shape', args: {} }]));

      expect(node.data.label).toBe('新節點');
      expect(node.data.shapeType).toBe('rounded');
      expect([node.width, node.height]).toEqual([160, 60]);
      expect(node.data).toMatchObject({ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderWidth: 1.5 });
      expect(node.locked).toBe(false);
    });

    it('a diamond gets the toolbar diamond size', () => {
      const node = createdNode(executeCanvasToolCalls(store, [{ name: 'create_shape', args: { shape: 'diamond' } }]));
      expect([node.width, node.height]).toEqual([150, 90]);
    });
  });
});

describe('#255 canvas tools: argument errors', () => {
  beforeEach(() => {
    store.getState().resetToSeed();
    store.temporal.getState().clear();
  });

  function errorOf(call: { name: string; args?: Record<string, unknown> }) {
    const batch = executeCanvasToolCalls(store, [call]);
    expect(batch.ok).toBe(false);
    const [result] = batch.results;
    if (result.status !== 'error') throw new Error(`expected an error, got ${JSON.stringify(result)}`);
    return result.error;
  }

  it('reports a wrong type', () => {
    expect(errorOf({ name: 'create_shape', args: { x: '10' } })).toMatch(/"x" must be a number/);
    expect(errorOf({ name: 'create_shape', args: { style: { fontSize: 'big' } } })).toMatch(/"style\.fontSize" must be a number/);
  });

  it('reports an unknown shape with the allowed values', () => {
    const error = errorOf({ name: 'create_shape', args: { shape: 'star' } });
    expect(error).toMatch(/"shape" must be one of/);
    expect(error).toContain('rectangle');
  });

  it('reports an unknown argument and an unknown tool', () => {
    expect(errorOf({ name: 'create_shape', args: { colour: 'red' } })).toMatch(/unknown argument "colour"/);
    expect(errorOf({ name: 'draw_unicorn', args: {} })).toMatch(/unknown tool "draw_unicorn"/);
  });

  it('a rejected call does not change the canvas', () => {
    const before = store.getState().nodes;
    errorOf({ name: 'create_shape', args: { shape: 'star' } });
    expect(store.getState().nodes).toBe(before);
  });
});

describe('#255 canvas tools: one Undo step per batch', () => {
  beforeEach(() => {
    store.getState().resetToSeed();
    store.temporal.getState().clear();
  });

  const twoShapes = [
    { name: 'create_shape', args: { text: 'Start' } },
    { name: 'create_shape', args: { text: 'End', y: 300 } },
  ];

  it('Undo removes the whole batch and Redo brings it back', () => {
    const nodesBefore = store.getState().nodes;
    const nodeIdsBefore = activePage().nodeIds;

    const batch = executeCanvasToolCalls(store, twoShapes);
    const ids = batch.results.map((r) => (r.status === 'ok' ? (r.result.id as string) : ''));
    expect(store.temporal.getState().pastStates).toHaveLength(1);

    store.getState().undo();
    expect(store.getState().nodes).toEqual(nodesBefore);
    expect(activePage().nodeIds).toEqual(nodeIdsBefore);

    store.getState().redo();
    expect(ids.map((id) => store.getState().nodes[id]?.data.label)).toEqual(['Start', 'End']);
    expect(activePage().nodeIds).toEqual([...nodeIdsBefore, ...ids]);
  });
});

describe('#255 canvas tools: a failing batch is rolled back', () => {
  beforeEach(() => {
    store.getState().resetToSeed();
    store.temporal.getState().clear();
  });

  const failingBatch = [
    { name: 'create_shape', args: { text: 'Start' } },
    { name: 'create_shape', args: { text: 'Middle' } },
    { name: 'create_shape', args: { shape: 'star' } },
    { name: 'create_shape', args: { text: 'Never' } },
  ];

  it('puts the canvas back, reports the failing call and why, and leaves no Undo step', () => {
    const before = store.getState();

    const batch = executeCanvasToolCalls(store, failingBatch);

    expect(batch.ok).toBe(false);
    expect(batch.results.map((r) => r.status)).toEqual(['rolledBack', 'rolledBack', 'error', 'skipped']);
    const failed = batch.results[2];
    expect(failed.status === 'error' && failed.error).toMatch(/"shape" must be one of/);

    const after = store.getState();
    expect(after.nodes).toBe(before.nodes);
    expect(after.pages).toBe(before.pages);
    expect(after.project).toBe(before.project);
    expect(store.temporal.getState().pastStates).toHaveLength(0);
  });

  it('manual edits after a failed batch are still recorded for Undo', () => {
    executeCanvasToolCalls(store, failingBatch);
    store.getState().addNode({ type: 'shape', data: { label: 'by hand' } });
    expect(store.temporal.getState().pastStates).toHaveLength(1);
  });
});

describe('#255 canvas tools: temporary references within a batch', () => {
  beforeEach(() => {
    store.getState().resetToSeed();
    store.temporal.getState().clear();
  });

  /** A tool that takes object IDs, standing in for the Connector / modify tools of later tickets. */
  const labelsOf: CanvasTool<{ objectId: string; otherIds?: string[] }> = {
    definition: {
      name: 'labels_of',
      description: 'Return the text of the given objects.',
      parameters: {
        type: 'object',
        properties: {
          objectId: { type: 'string' },
          otherIds: { type: 'array', items: { type: 'string' } },
        },
        required: ['objectId'],
      },
    },
    run: ({ store: s }, { objectId, otherIds = [] }) => ({
      labels: [objectId, ...otherIds].map((id) => s.getState().nodes[id]?.data.label ?? `missing ${id}`),
    }),
  };

  it('a later call can use the ref of an object created earlier in the batch', () => {
    const batch = executeCanvasToolCalls(
      store,
      [
        { name: 'create_shape', args: { text: 'Start', ref: 'start' } },
        { name: 'create_shape', args: { text: 'End', ref: 'end' } },
        { name: 'labels_of', args: { objectId: 'start', otherIds: ['end', 'start'] } },
      ],
      { tools: [...canvasTools, labelsOf] }
    );

    expect(batch.ok).toBe(true);
    const last = batch.results[2];
    expect(last.status === 'ok' && last.result.labels).toEqual(['Start', 'End', 'Start']);
  });

  it('a ref only stands for an object ID, never for text', () => {
    const node = createdNode(
      executeCanvasToolCalls(store, [
        { name: 'create_shape', args: { text: 'start', ref: 'start' } },
        { name: 'create_shape', args: { text: 'start' } },
      ]),
      1
    );
    expect(node.data.label).toBe('start');
  });

  it('rejects a ref used twice in one batch', () => {
    const batch = executeCanvasToolCalls(store, [
      { name: 'create_shape', args: { ref: 'a' } },
      { name: 'create_shape', args: { ref: 'a' } },
    ]);
    const failed = batch.results[1];
    expect(failed.status === 'error' && failed.error).toMatch(/ref "a" is already used/);
  });
});

describe('#255 canvas tools: definitions', () => {
  const ALLOWED_KEYS = new Set(['type', 'properties', 'items', 'enum', 'required', 'description']);
  const ALLOWED_TYPES = new Set(['object', 'string', 'number', 'integer', 'boolean', 'array']);

  function disallowedIn(schema: Record<string, unknown>, path: string): string[] {
    const problems: string[] = [];
    for (const [key, value] of Object.entries(schema)) {
      if (!ALLOWED_KEYS.has(key)) problems.push(`${path}: keyword "${key}"`);
    }
    if (!ALLOWED_TYPES.has(schema.type as string)) problems.push(`${path}: type "${String(schema.type)}"`);
    for (const [name, child] of Object.entries((schema.properties as Record<string, Record<string, unknown>>) ?? {})) {
      problems.push(...disallowedIn(child, `${path}.${name}`));
    }
    if (schema.items) problems.push(...disallowedIn(schema.items as Record<string, unknown>, `${path}[]`));
    return problems;
  }

  it('every tool has a name, a description and object parameters', () => {
    expect(canvasToolDefinitions.map((d) => d.name)).toContain('create_shape');
    for (const definition of canvasToolDefinitions) {
      expect(definition.name).toMatch(/^[a-z_]+$/);
      expect(definition.description.length).toBeGreaterThan(20);
      expect(definition.parameters.type).toBe('object');
    }
  });

  it('every schema uses only the JSON Schema subset all models accept', () => {
    for (const definition of canvasToolDefinitions) {
      expect(disallowedIn(definition.parameters as unknown as Record<string, unknown>, definition.name)).toEqual([]);
    }
  });
});

describe('#255 canvas tools: current Page and auto-save', () => {
  const DEBOUNCE_MS = 500;
  let database: CreativeNeuroDB;
  let stop: () => void;
  let puts: number;

  beforeEach(() => {
    vi.useFakeTimers();
    store.getState().resetToSeed();
    store.temporal.getState().clear();
    database = new CreativeNeuroDB();
    puts = 0;
    const put = database.projects.put.bind(database.projects);
    database.projects.put = ((item: Parameters<typeof put>[0]) => {
      puts += 1;
      return put(item);
    }) as typeof database.projects.put;
    stop = setupAutoSave(store, database, DEBOUNCE_MS);
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it('a batch is saved like a manual edit', async () => {
    const node = createdNode(executeCanvasToolCalls(store, [{ name: 'create_shape', args: { text: 'Start' } }]));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(puts).toBe(1);
    const saved = await database.projects.get(store.getState().project.id);
    expect(saved?.nodes[node.id].data.label).toBe('Start');
  });

  it('only the current Page of the open project changes', () => {
    const { pages, activePageId } = store.getState();
    const otherPageIds = Object.keys(pages).filter((id) => id !== activePageId);
    expect(otherPageIds.length).toBeGreaterThan(0);

    const node = createdNode(executeCanvasToolCalls(store, [{ name: 'create_shape', args: {} }]));

    expect(activePage().nodeIds).toContain(node.id);
    for (const id of otherPageIds) expect(store.getState().pages[id]).toBe(pages[id]);
  });
});

