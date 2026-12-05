/**
 * Ticket #89 round 3, items 6 + 8: double Enter / double Esc Focus navigation and path-based
 * (nested) Diagram Focus. Keys are driven through the real global keyboard entry point.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createStandaloneDiagramPayload } from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import { resetDiagramFocusEscape } from '../src/components/diagram/diagramFocusNavigation.ts';

const store = () => useProjectStore.getState();
const press = (key: string) =>
  handleGlobalKeyDown({ key, target: null, preventDefault: () => {} });

let clock = 1_000_000;
const advance = (ms: number) => {
  clock += ms;
  vi.setSystemTime(clock);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(clock);
  useProjectStore.getState().resetToSeed();
  useProjectStore.temporal.getState().clear();
  resetDiagramFocusEscape();
  advance(5000);
});
afterEach(() => {
  vi.useRealTimers();
});

function seedPageDiagram(): string {
  const id = store().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
  store().setDiagramMode(id, 'editing');
  store().setSelectedNodes([id]);
  return id;
}

/** Diagram A containing a nested Diagram B. Returns both ids. */
function seedNested(): { a: string; b: string } {
  const a = seedPageDiagram();
  const b = store().addDiagramInnerNode(a, {
    type: 'diagram',
    position: { x: 20, y: 20 },
    width: 320,
    height: 220,
  }) as string;
  return { a, b };
}

describe('Page: selecting a Diagram, Enter x2 enters Focus (#89 item 8)', () => {
  it('a single Enter does not enter Focus', () => {
    const d = seedPageDiagram();
    press('Enter');
    expect(store().focusedDiagramId).toBeNull();
    expect(Object.keys(store().nodes).length).toBeGreaterThan(0);
    expect(store().selectedNodeIds).toEqual([d]);
  });

  it('two Enter presses within the MindMap double-press window enter Focus', () => {
    const d = seedPageDiagram();
    press('Enter');
    advance(300);
    press('Enter');
    expect(store().focusedDiagramId).toBe(d);
  });

  it('two Enter presses further apart than the window do not', () => {
    seedPageDiagram();
    press('Enter');
    advance(700);
    press('Enter');
    expect(store().focusedDiagramId).toBeNull();
  });

  it('another key between the two Enters resets the sequence', () => {
    seedPageDiagram();
    press('Enter');
    advance(100);
    press('ArrowRight');
    advance(100);
    press('Enter');
    expect(store().focusedDiagramId).toBeNull();
  });
});

describe('Focus: Esc x2 exits (#89 item 8)', () => {
  it('a single Esc keeps Focus, the second within the window exits', () => {
    const d = seedPageDiagram();
    store().setFocusedDiagramId(d);
    press('Escape');
    expect(store().focusedDiagramId).toBe(d);
    advance(300);
    press('Escape');
    expect(store().focusedDiagramId).toBeNull();
  });

  it('two Esc presses further apart than the window do not exit', () => {
    const d = seedPageDiagram();
    store().setFocusedDiagramId(d);
    press('Escape');
    advance(700);
    press('Escape');
    expect(store().focusedDiagramId).toBe(d);
  });

  it('an Esc that cancels connect mode does not count toward the two presses', () => {
    const d = seedPageDiagram();
    store().setFocusedDiagramId(d);
    store().setToolMode('connect');
    press('Escape'); // cancels connect mode
    expect(store().toolMode).toBe('select');
    advance(100);
    press('Escape'); // first counted press
    expect(store().focusedDiagramId).toBe(d);
    advance(100);
    press('Escape'); // second counted press
    expect(store().focusedDiagramId).toBeNull();
  });

  it('an Esc that cancels inline editing does not count either, and disarms a pending press', () => {
    const d = seedPageDiagram();
    const shape = store().addDiagramInnerNode(d, { type: 'shape', position: { x: 0, y: 0 } }) as string;
    store().setFocusedDiagramId(d);
    press('Escape'); // armed
    advance(100);
    store().setActiveDiagramSelection({
      diagramPath: [d],
      nodeIds: [shape],
      edgeIds: [],
      editingItemId: shape,
      editingInitialValue: null,
    });
    press('Escape'); // cancels the edit
    expect(store().activeDiagramSelection?.editingItemId).toBeNull();
    expect(store().focusedDiagramId).toBe(d);
    advance(100);
    press('Escape'); // arms again (previous press was disarmed)
    expect(store().focusedDiagramId).toBe(d);
  });
});

describe('Nested Diagram Focus is path based (#89 item 6)', () => {
  it('Enter x2 on a Diagram inside a Diagram enters Focus on the nested path', () => {
    const { a, b } = seedNested();
    store().setActiveDiagramSelection({
      diagramPath: [a],
      nodeIds: [b],
      edgeIds: [],
      editingItemId: null,
      editingInitialValue: null,
    });
    press('Enter');
    expect(store().focusedDiagramId).toBeNull();
    advance(200);
    press('Enter');
    expect(store().focusedDiagramPath).toEqual([a, b]);
    expect(store().focusedDiagramId).toBe(a);
  });

  it('Enter x2 inside a Focused Diagram on a nested Diagram descends one level', () => {
    const { a, b } = seedNested();
    store().setFocusedDiagramId(a);
    store().setActiveDiagramSelection({
      diagramPath: [a],
      nodeIds: [b],
      edgeIds: [],
      editingItemId: null,
      editingInitialValue: null,
    });
    press('Enter');
    advance(200);
    press('Enter');
    expect(store().focusedDiagramPath).toEqual([a, b]);
  });

  it('nested Esc x2 exits exactly one level, the next Esc x2 leaves Focus', () => {
    const { a, b } = seedNested();
    store().setFocusedDiagramPath([a, b]);
    press('Escape');
    advance(200);
    press('Escape');
    expect(store().focusedDiagramPath).toEqual([a]);
    expect(store().focusedDiagramId).toBe(a);
    advance(2000);
    press('Escape');
    advance(200);
    press('Escape');
    expect(store().focusedDiagramId).toBeNull();
    expect(store().focusedDiagramPath).toEqual([]);
  });

  it('keys inside nested Focus act on the nested Diagram document only', () => {
    const { a, b } = seedNested();
    store().setFocusedDiagramPath([a, b]);
    const aCount = store().nodes[a].data.diagram!.nodes.length;
    press('v');
    press('r');
    expect(store().toolMode).toBe('shape');
    const nestedDoc = () => store().nodes[a].data.diagram!.nodes.find((n) => n.id === b)!.data.diagram!;
    expect(nestedDoc().nodes.length).toBe(0);
    store().addDiagramInnerNode([a, b], { type: 'shape', position: { x: 1, y: 1 } });
    expect(nestedDoc().nodes.length).toBe(1);
    expect(store().nodes[a].data.diagram!.nodes.length).toBe(aCount);
  });

  it('single-level Focus keeps working through the id setter', () => {
    const d = seedPageDiagram();
    store().setFocusedDiagramId(d);
    expect(store().focusedDiagramPath).toEqual([d]);
    store().setFocusedDiagramId(null);
    expect(store().focusedDiagramPath).toEqual([]);
  });
});
