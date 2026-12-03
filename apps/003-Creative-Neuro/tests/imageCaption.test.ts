/**
 * Issue #56: Image object caption (top/bottom double-click, width-matched, align & overflow modes)
 * Vertical TDD tests following rules.md Section 9.1 & .agents/skills/tdd/SKILL.md
 */
import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import { resolveImageCaptionConfig } from '../src/components/canvas/nodes/nodeStyleUtils.ts';
import { ImageNode } from '../src/components/canvas/nodes/ImageNode.tsx';
import {
  ImageCaptionPalette,
} from '../src/components/canvas/NodeFloatingActionBar.tsx';
import {
  exportCanvasAsSvg,
  exportProjectAsJsonWithAssets,
  importProjectFromJson,
} from '../src/utils/exportUtils.ts';
import { CreativeNeuroDB } from '../src/db/index.ts';
import { useProjectStore } from '../src/store/projectStore.ts';

describe('Issue #56: Image Object Caption', () => {
  describe('Slice 1: Caption config resolution', () => {
    it('resolves defaults and explicit captionPosition, textAlign, and captionOverflow', () => {
      expect(resolveImageCaptionConfig(undefined)).toEqual({
        caption: '',
        captionPosition: 'bottom',
        textAlign: 'center',
        captionOverflow: 'wrap',
        fontSize: 12,
        color: undefined,
      });

      expect(
        resolveImageCaptionConfig({
          caption: 'Architecture overview',
          captionPosition: 'top',
          textAlign: 'left',
          captionOverflow: 'truncate',
          fontSize: 16,
          color: '#06b6d4',
        })
      ).toEqual({
        caption: 'Architecture overview',
        captionPosition: 'top',
        textAlign: 'left',
        captionOverflow: 'truncate',
        fontSize: 16,
        color: '#06b6d4',
      });

      expect(
        resolveImageCaptionConfig({
          caption: 'Wide caption',
          style: { textAlign: 'right', fontSize: 14, color: '#f43f5e' },
          captionOverflow: 'visible',
        })
      ).toEqual({
        caption: 'Wide caption',
        captionPosition: 'bottom',
        textAlign: 'right',
        captionOverflow: 'visible',
        fontSize: 14,
        color: '#f43f5e',
      });
    });
  });

  describe('Slice 2: ImageNode caption rendering (top/bottom, width-matched, align & overflow)', () => {
    beforeEach(() => {
      useProjectStore.getState().resetToSeed();
    });

    it('renders caption below or above the image matching image width with alignment and overflow attributes', () => {
      const store = useProjectStore.getState();
      const imgId = store.addNode({
        type: 'image',
        position: { x: 100, y: 100 },
        width: 280,
        height: 160,
        data: {
          label: 'photo.png',
          src: 'https://example.com/photo.png',
          caption: 'Figure 1: System Topology',
          captionPosition: 'top',
          textAlign: 'right',
          captionOverflow: 'truncate',
        },
      });
      const node = useProjectStore.getState().nodes[imgId];

      const markupTop = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(ImageNode, {
            id: imgId,
            data: node.data,
            selected: false,
            width: 280,
            height: 160,
          } as never)
        )
      );

      expect(markupTop).toContain(`data-testid="image-caption-${imgId}"`);
      expect(markupTop).toContain('data-caption-position="top"');
      expect(markupTop).toContain('data-caption-overflow="truncate"');
      expect(markupTop).toContain('text-align:right');
      expect(markupTop).toContain('Figure 1: System Topology');

      useProjectStore.getState().updateNodeData(imgId, {
        captionPosition: 'bottom',
        textAlign: 'left',
        captionOverflow: 'visible',
      });
      const updated = useProjectStore.getState().nodes[imgId];

      const markupBottom = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(ImageNode, {
            id: imgId,
            data: updated.data,
            selected: true,
            width: 280,
            height: 160,
          } as never)
        )
      );

      expect(markupBottom).toContain('data-caption-position="bottom"');
      expect(markupBottom).toContain('data-caption-overflow="visible"');
      expect(markupBottom).toContain('text-align:left');
    });
  });

  describe('Slice 3: Floating Action Bar caption controls', () => {
    beforeEach(() => {
      useProjectStore.getState().resetToSeed();
    });

    it('renders ImageCaptionPalette options and updates image caption settings in store', () => {
      const store = useProjectStore.getState();
      const imgId = store.addNode({
        type: 'image',
        position: { x: 0, y: 0 },
        width: 240,
        height: 180,
        data: { label: 'img.png', src: 'https://example.com/a.png' },
      });

      const paletteMarkup = renderToStaticMarkup(
        React.createElement(ImageCaptionPalette, {
          captionPosition: 'bottom',
          textAlign: 'center',
          captionOverflow: 'wrap',
          isDark: true,
          onApply: () => {},
        })
      );
      expect(paletteMarkup).toContain('data-testid="image-caption-menu"');
      expect(paletteMarkup).toContain('data-testid="caption-position-top"');
      expect(paletteMarkup).toContain('data-testid="caption-position-bottom"');
      expect(paletteMarkup).toContain('data-testid="caption-align-left"');
      expect(paletteMarkup).toContain('data-testid="caption-align-center"');
      expect(paletteMarkup).toContain('data-testid="caption-align-right"');
      expect(paletteMarkup).toContain('data-testid="caption-overflow-truncate"');
      expect(paletteMarkup).toContain('data-testid="caption-overflow-wrap"');
      expect(paletteMarkup).toContain('data-testid="caption-overflow-visible"');

      useProjectStore.getState().updateNodeData(imgId, {
        caption: 'Updated caption',
        captionPosition: 'top',
        textAlign: 'left',
        captionOverflow: 'truncate',
      });
      const updated = useProjectStore.getState().nodes[imgId].data;
      expect(updated.caption).toBe('Updated caption');
      expect(updated.captionPosition).toBe('top');
      expect(updated.textAlign).toBe('left');
      expect(updated.captionOverflow).toBe('truncate');
    });
  });

  describe('Slice 4: Persistence (.neuro.json) & WYSIWYG SVG export', () => {
    beforeEach(() => {
      useProjectStore.getState().resetToSeed();
    });

    it('preserves image caption properties across .neuro.json export and import', async () => {
      const store = useProjectStore.getState();
      const imgId = store.addNode({
        type: 'image',
        position: { x: 120, y: 140 },
        width: 240,
        height: 160,
        data: {
          label: 'arch.png',
          src: 'https://example.com/arch.png',
          caption: 'Persisted Caption',
          captionPosition: 'top',
          textAlign: 'right',
          captionOverflow: 'truncate',
          fontSize: 15,
          color: '#06b6d4',
        },
      });

      const db = new CreativeNeuroDB();
      const jsonStr = await exportProjectAsJsonWithAssets(useProjectStore.getState(), db);
      const imported = importProjectFromJson(jsonStr);
      const importedNode = imported.nodes?.[imgId];
      expect(importedNode).toBeDefined();
      expect(importedNode?.data.caption).toBe('Persisted Caption');
      expect(importedNode?.data.captionPosition).toBe('top');
      expect(importedNode?.data.textAlign).toBe('right');
      expect(importedNode?.data.captionOverflow).toBe('truncate');
      expect(importedNode?.data.fontSize).toBe(15);
      expect(importedNode?.data.color).toBe('#06b6d4');
    });

    it('renders image caption in SVG export with position, text-anchor, and overflow modes', () => {
      const store = useProjectStore.getState();
      const topTruncateId = store.addNode({
        type: 'image',
        position: { x: 100, y: 120 },
        width: 200,
        height: 140,
        data: {
          label: 'top.png',
          src: 'https://example.com/top.png',
          caption: 'Top Truncated Caption',
          captionPosition: 'top',
          textAlign: 'left',
          captionOverflow: 'truncate',
        },
      });
      const bottomWrapId = store.addNode({
        type: 'image',
        position: { x: 400, y: 120 },
        width: 120,
        height: 100,
        data: {
          label: 'wrap.png',
          src: 'https://example.com/wrap.png',
          caption: 'A very long caption that should wrap across multiple lines',
          captionPosition: 'bottom',
          textAlign: 'right',
          captionOverflow: 'wrap',
        },
      });

      const activePage = useProjectStore.getState().pages[useProjectStore.getState().activePageId];
      const svg = exportCanvasAsSvg(activePage, false);

      expect(svg).toContain('Top Truncated Caption');
      expect(svg).toContain(`clip-caption-${topTruncateId}`);
      expect(svg).toContain('text-anchor="start"');

      expect(svg).toContain(`data-node-id="${bottomWrapId}"`);
      expect(svg).toContain('text-anchor="end"');
      expect(svg).toContain('<tspan');
    });
  });
});
