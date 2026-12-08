import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { createStandaloneMindMapPayload } from '../src/engine/index.ts';
import { resolveSyncedMermaidDraft } from '../src/components/mindmap/MindMapFocusModal.tsx';

describe('Ticket #67 Store: Mermaid Import Prompt & Non-Destructive Sync Toggle', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('imports valid Mermaid, rejects invalid syntax without mutating nodes, and supports raw-text-only fallback', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));

    const badRes = store.importMermaidIntoMindMap([mmId], 'flowchart TD\n  A --> B');
    expect(badRes.ok).toBe(false);
    expect(badRes.error).toBeTruthy();
    expect(useProjectStore.getState().nodes[mmId].data.mindmap!.nodes.length).toBe(1);

    // Raw text display mode stores raw text without rendering or mutating visual nodes
    store.setMindMapMermaidRawTextOnly([mmId], 'flowchart TD\n  A --> B');
    let doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.mermaidRawMode).toBe(true);
    expect(doc.mermaidCode).toBe('flowchart TD\n  A --> B');
    expect(doc.mermaidSyncEnabled).toBe(false);
    expect(doc.nodes.length).toBe(1);

    // Valid import succeeds and exits raw mode
    const goodRes = store.importMermaidIntoMindMap(
      [mmId],
      'mindmap\n  root((Imported Root))\n    Branch 1\n    Branch 2'
    );
    expect(goodRes.ok).toBe(true);
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.mermaidRawMode).toBe(false);
    expect(doc.nodes.some((n) => n.data.label === 'Imported Root')).toBe(true);
    expect(doc.nodes.some((n) => n.data.label === 'Branch 1')).toBe(true);
  });

  it('performs bidirectional sync cleanly when enabled and preserves non-Mermaid objects', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
    const rootId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;

    // Add Image inside MindMap
    const imgId = store.addMindMapInnerNode([mmId], {
      type: 'image',
      position: { x: 400, y: 300 },
      label: 'Asset Image',
      data: { src: 'https://example.com/img.png' },
    })!;

    // Enable bidirectional sync (default off)
    expect(useProjectStore.getState().nodes[mmId].data.mindmap!.mermaidSyncEnabled).toBe(false);
    store.setMindMapMermaidSync([mmId], true);

    // Canvas -> Mermaid: adding child auto-updates mermaidCode
    store.addMindMapChild([mmId], rootId, 'Live Child');
    let doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.mermaidSyncEnabled).toBe(true);
    expect(doc.mermaidCode).toContain('Live Child');
    expect(doc.mermaidCode).not.toContain('Asset Image');

    // Mermaid -> Canvas: modifying Mermaid adds sibling while preserving Image!
    const syncRes = store.syncMindMapMermaidCode(
      [mmId],
      'mindmap\n  root((Main Topic))\n    Live Child\n    Synced Child'
    );
    expect(syncRes.ok).toBe(true);
    doc = useProjectStore.getState().nodes[mmId].data.mindmap!;
    expect(doc.nodes.some((n) => n.data.label === 'Synced Child')).toBe(true);
    expect(doc.nodes.some((n) => n.id === imgId && n.type === 'image')).toBe(true);
  });

  it('guards unsaved mermaidDraft from being overwritten by canvas edits when sync and raw mode are disabled', () => {
    const store = useProjectStore.getState();
    const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
    const rootId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
    const docBefore = useProjectStore.getState().nodes[mmId].data.mindmap!;

    // 1. Opening panel initializes draft from serialized doc
    const initRes = resolveSyncedMermaidDraft({
      doc: docBefore,
      currentDraft: '',
      hasUnsavedDraft: false,
      contextChanged: true,
    });
    expect(initRes.shouldUpdate).toBe(true);
    expect(initRes.nextDraft).toContain('Main Topic');
    expect(initRes.nextHasUnsavedDraft).toBe(false);

    // 2. User types an unsaved draft in CodeMirror before clicking Import, then edits canvas
    const userDraft = 'mindmap\n  root((Unsaved Draft))\n    Pending Branch';
    store.addMindMapChild([mmId], rootId, 'Canvas Added Node');
    const docAfterCanvasEdit = useProjectStore.getState().nodes[mmId].data.mindmap!;

    const guardedRes = resolveSyncedMermaidDraft({
      doc: docAfterCanvasEdit,
      currentDraft: userDraft,
      hasUnsavedDraft: true,
      contextChanged: false,
    });
    expect(guardedRes.shouldUpdate).toBe(false);
    expect(guardedRes.nextDraft).toBe(userDraft);
    expect(guardedRes.nextHasUnsavedDraft).toBe(true);

    // 3. When draft has NO unsaved edits, canvas edits still keep the editor fresh
    const untouchedRes = resolveSyncedMermaidDraft({
      doc: docAfterCanvasEdit,
      currentDraft: initRes.nextDraft,
      hasUnsavedDraft: false,
      contextChanged: false,
    });
    expect(untouchedRes.shouldUpdate).toBe(true);
    expect(untouchedRes.nextDraft).toContain('Canvas Added Node');

    // 4. Enabling Sync or Raw Mode overrides guard and syncs document state
    store.setMindMapMermaidSync([mmId], true);
    const docWithSync = useProjectStore.getState().nodes[mmId].data.mindmap!;
    const syncRes = resolveSyncedMermaidDraft({
      doc: docWithSync,
      currentDraft: userDraft,
      hasUnsavedDraft: true,
      contextChanged: false,
    });
    expect(syncRes.shouldUpdate).toBe(true);
    expect(syncRes.nextDraft).toContain('Canvas Added Node');
    expect(syncRes.nextHasUnsavedDraft).toBe(false);
  });
});
