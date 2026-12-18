/**
 * Canvas Tools offer only what a person can do by hand (spec #248).
 * Public seams: the tool definitions, `readCanvas`, `executeCanvasToolCalls`, the Toolbar's shape
 * menu, and the Text Style palette.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '../src/store/projectStore.ts';
import { canvasToolDefinitions, executeCanvasToolCalls, readCanvas } from '../src/canvasTools/index.ts';
import { SHAPE_OPTIONS } from '../src/components/workspace/Toolbar.tsx';
import { NODE_BAR_SHAPE_ITEMS, TextStylePalette } from '../src/components/canvas/NodeFloatingActionBar.tsx';

const store = useProjectStore;

function freshPage() {
  store.getState().resetToSeed();
  store.getState().addPage('AI');
  store.temporal.getState().clear();
}

/** Every `shape` enum offered by any Canvas Tool. */
function toolShapeEnums(): string[][] {
  const enums: string[][] = [];
  for (const def of canvasToolDefinitions) {
    const shape = (def.parameters.properties as Record<string, { enum?: string[] }>).shape;
    if (shape?.enum) enums.push(shape.enum);
  }
  return enums;
}

describe('Canvas Tools offer the same outlines as the manual menus', () => {
  const manual = SHAPE_OPTIONS.map((o) => o.shape).sort();

  it('the Toolbar and the floating action bar offer the same outlines', () => {
    expect(NODE_BAR_SHAPE_ITEMS.map((o) => o.type).sort()).toEqual(manual);
  });

  it('every tool that takes an outline offers exactly the manual outlines', () => {
    const enums = toolShapeEnums();
    expect(enums.length).toBeGreaterThanOrEqual(4);
    for (const e of enums) expect([...e].sort()).toEqual(manual);
  });

  it('rejects an outline that is not in the manual menus', () => {
    freshPage();
    for (const shape of ['stadium', 'database', 'note']) {
      const batch = executeCanvasToolCalls(store, [{ name: 'create_shape', args: { shape, text: 'x' } }]);
      expect(batch.ok).toBe(false);
    }
  });

  it('reads a legacy stadium or database Shape under its manual name', () => {
    freshPage();
    const s = store.getState();
    s.addNode({ id: 'st', type: 'shape', position: { x: 0, y: 0 }, width: 160, height: 60, data: { label: 'Start', shapeType: 'stadium' } });
    s.addNode({ id: 'db', type: 'shape', position: { x: 200, y: 0 }, width: 160, height: 60, data: { label: 'DB', shapeType: 'database' } });
    const summary = readCanvas(store);
    expect(summary.objects.find((o) => o.id === 'st')?.shape).toBe('pill');
    expect(summary.objects.find((o) => o.id === 'db')?.shape).toBe('cylinder');
  });
});

describe('Bold text can be set by hand as well as by the tools', () => {
  const base = {
    color: '#0f172a',
    fontSize: 14,
    textAlign: 'center' as const,
    verticalAlign: 'middle' as const,
    isDark: false,
    onApplyStyle: () => {},
    onClose: () => {},
  };

  it('the Text Style palette shows a Bold toggle reflecting the current weight', () => {
    const bold = renderToStaticMarkup(React.createElement(TextStylePalette, { ...base, fontWeight: 'bold' }));
    expect(bold).toMatch(/data-testid="text-bold"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-testid="text-bold"/);
    const normal = renderToStaticMarkup(React.createElement(TextStylePalette, { ...base, fontWeight: 'normal' }));
    expect(normal).toMatch(/data-testid="text-bold"[^>]*aria-pressed="false"|aria-pressed="false"[^>]*data-testid="text-bold"/);
  });

  it('hides the Bold toggle where the text cannot be bold (no weight given)', () => {
    const markup = renderToStaticMarkup(React.createElement(TextStylePalette, base));
    expect(markup).not.toContain('data-testid="text-bold"');
  });

  it('the tools still accept bold, since a person can now set it too', () => {
    freshPage();
    const batch = executeCanvasToolCalls(store, [
      { name: 'create_shape', args: { shape: 'rectangle', text: 'x', style: { fontWeight: 'bold' } } },
    ]);
    expect(batch.ok).toBe(true);
  });
});

describe('AI image tools have a matching manual entry (#252)', () => {
  const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const offered = (name: string) => canvasToolDefinitions.some((def) => def.name === name);

  it('generate_image: the Toolbar button, the empty-canvas menu and the generate dialog', () => {
    expect(offered('generate_image')).toBe(true);
    expect(source('../src/components/workspace/Toolbar.tsx')).toContain('toolbar-generate-image');
    expect(source('../src/components/canvas/ContextMenu.tsx')).toContain('context-generate-image');
    expect(source('../src/components/aiImage/GenerateImageDialog.tsx')).toContain('generate-image-transparent');
  });

  it('edit_image: the Image action bar button and the context menu entry', () => {
    expect(offered('edit_image')).toBe(true);
    expect(source('../src/components/canvas/NodeFloatingActionBar.tsx')).toContain('action-image-edit');
    expect(source('../src/components/canvas/ContextMenu.tsx')).toContain('context-edit-image');
  });

  it('convert_image_to_graphic: the Image context menu entry and the preview dialog Confirm button (#305)', () => {
    expect(offered('convert_image_to_graphic')).toBe(true);
    expect(source('../src/components/imageToGraphic/ConvertImageMenuItems.tsx')).toContain('context-convert-image-diagram');
    expect(source('../src/components/canvas/ContextMenu.tsx')).toContain('ConvertImageMenuItems');
    expect(source('../src/components/imageToGraphic/ConvertPreviewDialog.tsx')).toContain('convert-preview-confirm');
  });
});
