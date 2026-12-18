/**
 * #329 — MCP groundwork: every request can get its own Project Store, and the canvas tools use the
 * Store and Asset source they are handed. Public seams: `createProjectStore`, `executeCanvasToolCalls`,
 * `loadProjectAssets`. Runs in Node (no browser, no IndexedDB).
 */
import { describe, it, expect } from 'vitest';
import { createProjectStore, useProjectStore } from '../src/store/projectStore.ts';
import { executeCanvasToolCalls, loadProjectAssets, readCanvas, type CanvasToolCall } from '../src/canvasTools/index.ts';
import { appAssetSource } from '../src/canvasTools/appAssetSource.ts';
import { CreativeNeuroDB, saveAsset } from '../src/db/index.ts';

const BATCH: CanvasToolCall[] = [
  { name: 'create_text', args: { text: 'Hello', x: 10, y: 20 } },
  { name: 'create_shape', args: { shape: 'rectangle', x: 200, y: 50, width: 120, height: 80 } },
];

function seeded(name = 'A') {
  const store = createProjectStore();
  store.getState().resetToSeed();
  store.getState().addPage(name);
  store.temporal.getState().clear();
  return store;
}

const nodeTypes = (store: ReturnType<typeof createProjectStore>) =>
  Object.values(store.getState().nodes).map((n) => n.type).sort();

describe('#329 createProjectStore', () => {
  it('creates independent Stores: editing and Undo in one never touch another', () => {
    const a = seeded('A');
    const b = seeded('B');
    const bBefore = nodeTypes(b);

    expect(executeCanvasToolCalls(a, BATCH).ok).toBe(true);
    expect(nodeTypes(a).length).toBe(bBefore.length + 2);
    expect(nodeTypes(b)).toEqual(bBefore);
    expect(b.temporal.getState().pastStates.length).toBe(0);

    expect(a.temporal.getState().pastStates.length).toBe(1);
    a.getState().undo();
    expect(nodeTypes(a)).toEqual(bBefore);

    // Undo history is per Store: B has nothing to undo, and undoing A did not clear B.
    executeCanvasToolCalls(b, BATCH);
    a.getState().undo();
    expect(nodeTypes(b).length).toBe(bBefore.length + 2);
  });

  it('runs a batch on a new Store with the same result as on the app Store, leaving the app Store untouched', () => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.getState().addPage('Same');
    useProjectStore.temporal.getState().clear();
    const appBefore = JSON.stringify(useProjectStore.getState().nodes);
    const appUndoBefore = useProjectStore.temporal.getState().pastStates.length;

    const fresh = createProjectStore();
    fresh.getState().resetToSeed();
    fresh.getState().addPage('Same');
    fresh.temporal.getState().clear();
    const onFresh = executeCanvasToolCalls(fresh, BATCH);

    expect(JSON.stringify(useProjectStore.getState().nodes)).toBe(appBefore);
    expect(useProjectStore.temporal.getState().pastStates.length).toBe(appUndoBefore);

    const onApp = executeCanvasToolCalls(useProjectStore, BATCH);
    const shape = (b: typeof onApp) => b.results.map((r) => r.status);
    expect(shape(onFresh)).toEqual(shape(onApp));
    expect(onFresh.ok).toBe(true);
    const summary = (s: typeof fresh) =>
      readCanvas(s).objects.map((o) => ({ ...o, id: undefined }));
    expect(summary(fresh)).toEqual(summary(useProjectStore as unknown as typeof fresh));
  });

  it('two Stores running tools at the same time do not mix their data', async () => {
    const stores = [seeded('One'), seeded('Two'), seeded('Three')];
    await Promise.all(
      stores.map(async (store, i) => {
        for (let step = 0; step < 3; step++) {
          await Promise.resolve();
          executeCanvasToolCalls(store, [{ name: 'create_text', args: { text: `store${i}-${step}`, x: step * 10, y: 0 } }]);
        }
      })
    );
    stores.forEach((store, i) => {
      const texts = Object.values(store.getState().nodes)
        .filter((n) => n.type === 'text')
        .map((n) => (n.data as { label?: string }).label)
        .filter((label) => label?.startsWith('store'));
      expect(texts.sort()).toEqual([0, 1, 2].map((s) => `store${i}-${s}`));
    });
  });
});

describe('#329 loadProjectAssets takes its source', () => {
  it('reads the Assets from the source it is given, not from local storage', async () => {
    const calls: string[] = [];
    const assets = await loadProjectAssets('p1', async (projectId) => {
      calls.push(projectId);
      return [{ id: 'cloud-1', fileName: 'cat.png', width: 10, height: 20 }];
    });
    expect(calls).toEqual(['p1']);
    expect(assets.get('cloud-1')).toEqual({ fileName: 'cat.png', width: 10, height: 20 });
  });

  it('the app source reads the given local database', async () => {
    const database = new CreativeNeuroDB();
    await saveAsset({ id: 'a1', projectId: 'p1', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==', createdAt: 1, fileName: 'x.png' }, database);
    const assets = await loadProjectAssets('p1', appAssetSource(database));
    expect([...assets.keys()]).toEqual(['a1']);
  });
});
