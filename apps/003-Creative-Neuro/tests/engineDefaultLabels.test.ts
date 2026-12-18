/**
 * #198 — Objects the engine creates get their default names in the interface language. The engine
 * does not know the interface language: the interface provides the names (src/i18n does it on
 * load), and the engine falls back to English.
 */
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  ENGLISH_DEFAULT_LABELS,
  defaultLabels,
  provideDefaultLabels,
} from '../src/engine/defaultLabels.ts';
import { buildLastCreatedTypePayload, buildToolCreationPayload } from '../src/engine/interaction/interactionCreate.ts';
import { resolveNewNodeDefaults } from '../src/engine/interaction/nodeDefaults.ts';
import { createStandaloneMindMapPayload } from '../src/engine/mindmap/mindmapDocumentEngine.ts';
import { createStandaloneDiagramPayload } from '../src/engine/diagram/diagramDocumentEngine.ts';
import { createMindMapDiagramPayload } from '../src/engine/mindmap/mindmapEngine.ts';
import { initLanguage, setLanguagePreference, mindMapThemeName, messages } from '../src/i18n/index.ts';
import { MINDMAP_THEME_PRESETS } from '../src/engine/mindmap/mindmapDocumentEngine.ts';

const ctx = { isDark: false };
const at = { x: 0, y: 0 };

describe('#198 engine default names', () => {
  let restore = () => {};
  afterEach(() => restore());

  it('English when nothing is provided', () => {
    restore = provideDefaultLabels(() => ENGLISH_DEFAULT_LABELS);
    expect(buildToolCreationPayload('shape', at, ctx)?.data.label).toBe('New Node');
    expect(buildLastCreatedTypePayload('text', at, ctx).data.label).toBe('Text Note');
  });

  it('uses the provided names for every object the engine creates', () => {
    const zh = { ...ENGLISH_DEFAULT_LABELS, newNode: '新節點', textNote: '文字', newFrame: '新框架', image: '圖片', newIdea: '新想法', containerGroup: '容器群組', untitled: '未命名', untitledDiagram: '未命名圖表', mainTopic: '主題', centralTopic: '中心主題', mainIdea: (n: number) => `想法 ${n}` };
    restore = provideDefaultLabels(() => zh);

    expect(buildToolCreationPayload('shape', at, ctx)?.data.label).toBe('新節點');
    expect(buildToolCreationPayload('text', at, ctx)?.data.label).toBe('文字');
    expect(buildToolCreationPayload('frame', at, ctx)?.data.label).toBe('新框架');
    expect(buildToolCreationPayload('image', at, ctx)?.data.label).toBe('圖片');
    expect(buildLastCreatedTypePayload('shape', at, ctx).data.label).toBe('新想法');
    expect(buildLastCreatedTypePayload('frame', at, ctx).data.title).toBe('容器群組');
    expect(resolveNewNodeDefaults({ type: 'shape' }, false).data.label).toBe('新節點');

    const mindmap = createStandaloneMindMapPayload(at);
    expect(mindmap.data.title).toBe('未命名');
    expect(mindmap.data.mindmap.nodes[0].data.label).toBe('主題');
    expect(createStandaloneDiagramPayload(at).data.title).toBe('未命名圖表');
    expect(createMindMapDiagramPayload(at).data.mermaidCode).toContain('中心主題');
  });

  it('the interface provides the current language on load', () => {
    initLanguage({ storage: null, browserLanguages: ['zh-TW'] });
    expect(defaultLabels().newNode).toBe('新節點');
    setLanguagePreference('en');
    expect(defaultLabels().newNode).toBe('New Node');
  });

  it('mind map theme names follow the interface language', () => {
    initLanguage({ storage: null, browserLanguages: ['zh-TW'] });
    const names = MINDMAP_THEME_PRESETS.map((preset) => mindMapThemeName(messages(), preset.id, preset.name));
    expect(names).not.toContain('Classic Indigo');
    expect(new Set(names).size).toBe(MINDMAP_THEME_PRESETS.length);
    setLanguagePreference('en');
    expect(mindMapThemeName(messages(), 'indigo', 'Classic Indigo')).toBe('Classic Indigo');
    expect(mindMapThemeName(messages(), 'unknown', 'Custom')).toBe('Custom');
  });

  it('the engine never imports the interface language', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry.name) && /from ['"][^'"]*\/i18n\b/.test(fs.readFileSync(full, 'utf8'))) {
          offenders.push(full);
        }
      }
    };
    walk(path.resolve(__dirname, '../src/engine'));
    expect(offenders).toEqual([]);
  });
});
