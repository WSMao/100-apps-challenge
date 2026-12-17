/**
 * #335 — the SVG export of a Page takes the state it draws from as an argument, so a server can export a project it loaded
 * into its own store without the app's global store (which is empty or someone else's there).
 */
import { describe, expect, it } from 'vitest';
import { exportCanvasAsSvg } from '../src/utils/exportUtils';
import { createProjectStore, useProjectStore } from '../src/store/projectStore';
import { executeCanvasToolCalls } from '../src/canvasTools/index';

function storeWithShape(text: string, themeMode?: 'dark') {
  const store = createProjectStore();
  store.getState().createProject('P');
  const batch = executeCanvasToolCalls(store, [{ name: 'create_shape', args: { text, x: 0, y: 0 } }]);
  expect(batch.ok).toBe(true);
  if (themeMode) store.setState({ themeMode } as never);
  return store;
}

describe('exportCanvasAsSvg with an explicit state', () => {
  it('draws the objects of the state it is given, not those of the global store', () => {
    const state = storeWithShape('Request store').getState();
    const svg = exportCanvasAsSvg(state.pages[state.activePageId], state);
    expect(svg).toContain('Request store');
    expect(JSON.stringify(useProjectStore.getState().nodes)).not.toContain('Request store');
  });

  it('uses the state\'s theme for the background', () => {
    const state = storeWithShape('x', 'dark').getState();
    expect(exportCanvasAsSvg(state.pages[state.activePageId], state)).toContain('#0f172a');
  });

  it('exports the active Page of the given state when no Page is named', () => {
    const state = storeWithShape('Active page text').getState();
    expect(exportCanvasAsSvg(undefined, state)).toContain('Active page text');
  });
});
