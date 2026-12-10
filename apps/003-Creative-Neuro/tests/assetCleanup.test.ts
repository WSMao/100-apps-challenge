/**
 * #128 — Image assets nobody references are swept at start-up (not when a node is deleted, so undo
 * can bring the image back), and never while another tab is open. Finding references must see images
 * inside Diagrams and MindMaps, which also fixes `.neuro.json` export dropping images inside Diagrams.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { db, getAsset, repositoryFor, saveAsset, type ProjectRecord } from '../src/db/index.ts';
import { collectAssetIdsFromNode } from '../src/utils/pageClipboard.ts';
import { exportProjectAsJsonWithAssets, importProjectFromJson } from '../src/utils/exportUtils.ts';
import { sweepUnreferencedAssets } from '../src/workspace/assetCleanup.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { NeuroNode } from '../src/types/index.ts';

const image = (id: string, assetId: string) =>
  ({ id, type: 'image', position: { x: 0, y: 0 }, data: { label: '', assetId } }) as unknown as NeuroNode;

/** A Diagram on the page holding an image, and a nested Diagram holding another one. */
const diagramWithImages = (): NeuroNode =>
  ({
    id: 'diagram-1',
    type: 'diagram',
    position: { x: 0, y: 0 },
    data: {
      label: 'D',
      diagram: {
        nodes: [
          image('in-diagram', 'asset-in-diagram'),
          {
            id: 'nested',
            type: 'diagram',
            position: { x: 0, y: 0 },
            data: { label: 'nested', diagram: { nodes: [image('deep', 'asset-deep')], edges: [] } },
          },
        ],
        edges: [],
      },
    },
  }) as unknown as NeuroNode;

const projectWith = (id: string, nodes: NeuroNode[]): ProjectRecord => {
  const seed = createSeedProject();
  const pageId = seed.project.pageIds[0];
  return {
    ...seed.project,
    id,
    boards: seed.boards,
    pages: { [pageId]: { ...seed.pages[pageId], projectId: id, nodeIds: nodes.map((n) => n.id), edgeIds: [] } },
    pageIds: [pageId],
    activePageId: pageId,
    nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
    edges: {},
  };
};

const asset = (id: string, projectId: string) => ({
  id,
  projectId,
  mimeType: 'image/png',
  dataUrl: 'data:image/png;base64,AA==',
  createdAt: 0,
});

describe('#128 finding image references', () => {
  it('sees images inside Diagrams, nested Diagrams and MindMaps', () => {
    const found = new Set<string>();
    collectAssetIdsFromNode(diagramWithImages(), found);
    expect([...found].sort()).toEqual(['asset-deep', 'asset-in-diagram']);
  });

  it('.neuro.json export embeds images that sit inside a Diagram', async () => {
    await db.assets.clear();
    await saveAsset(asset('asset-in-diagram', 'p'));
    await saveAsset(asset('asset-deep', 'p'));
    const json = await exportProjectAsJsonWithAssets(projectWith('p', [diagramWithImages()]));
    expect(Object.keys(importProjectFromJson(json).assets ?? {}).sort()).toEqual(['asset-deep', 'asset-in-diagram']);
  });
});

describe('#128 sweeping unreferenced assets', () => {
  beforeEach(async () => {
    await db.projects.clear();
    await db.summaries.clear();
    await db.assets.clear();
    useProjectStore.getState().resetToSeed();
  });

  it('deletes assets no stored project or open document references', async () => {
    await repositoryFor(db).save(projectWith('p', [image('on-page', 'asset-on-page'), diagramWithImages()]));
    for (const id of ['asset-on-page', 'asset-in-diagram', 'asset-deep', 'asset-only-in-memory', 'asset-orphan']) {
      await saveAsset(asset(id, 'p'));
    }

    const removed = await sweepUnreferencedAssets(db, {
      referencedInMemory: new Set(['asset-only-in-memory']),
      otherTabsOpen: async () => false,
    });

    expect(removed).toEqual(['asset-orphan']);
    for (const kept of ['asset-on-page', 'asset-in-diagram', 'asset-deep', 'asset-only-in-memory']) {
      expect(await getAsset(kept)).toBeDefined();
    }
  });

  it('does nothing while another tab is open (its undo may still bring an image back)', async () => {
    await saveAsset(asset('asset-orphan', 'p'));
    const removed = await sweepUnreferencedAssets(db, {
      referencedInMemory: new Set(),
      otherTabsOpen: async () => true,
    });
    expect(removed).toEqual([]);
    expect(await getAsset('asset-orphan')).toBeDefined();
  });
});
