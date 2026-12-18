/**
 * Creative-Neuro Standalone MindMap Focus Editing Modal
 * Full-screen isolated workspace for focused MindMap editing with double-Esc exit.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronRight,
  Code2,
  Crosshair,
  Edit3,
  LayoutGrid,
  Palette,
  Scan,
  Upload,
  X,
} from 'lucide-react';
import type { MindMapDocument, NeuroNode } from '../../types/index.ts';
import {
  computeMindMapViewportForFit,
  resolveDiagramByPath,
  resolveMindMapByPath,
  serializeMindMapDocumentToMermaid,
} from '../../engine/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';
import { MermaidEditor } from '../editor/MermaidEditor.tsx';
import { MindMapThemeMenu } from './MindMapInnerItems.tsx';
import { MindMapViewportCanvas } from './MindMapViewportCanvas.tsx';

export {
  handleFocusMindMapKeyDown,
  type FocusMindMapKeyInput,
  type FocusMindMapKeyResult,
} from '../../engine/interaction/focusDoublePress.ts';
import { handleFocusMindMapKeyDown } from '../../engine/interaction/focusDoublePress.ts';
import { useMessages } from '../../i18n/index.ts';
import { isTemporaryNodeId } from '../../utils/temporaryNodes.ts';

export interface ResolveSyncedMermaidDraftParams {
  doc: MindMapDocument;
  currentDraft: string;
  hasUnsavedDraft: boolean;
  contextChanged: boolean;
}

export interface ResolveSyncedMermaidDraftResult {
  shouldUpdate: boolean;
  nextDraft: string;
  nextHasUnsavedDraft: boolean;
}

export function resolveSyncedMermaidDraft(
  params: ResolveSyncedMermaidDraftParams
): ResolveSyncedMermaidDraftResult {
  const { doc, currentDraft, hasUnsavedDraft, contextChanged } = params;
  const docMermaidCode = doc.mermaidCode;
  const docMermaidSync = Boolean(doc.mermaidSyncEnabled);
  const docMermaidRaw = Boolean(doc.mermaidRawMode);

  if (docMermaidRaw && docMermaidCode !== undefined) {
    return {
      shouldUpdate: true,
      nextDraft: docMermaidCode,
      nextHasUnsavedDraft: false,
    };
  }

  if (docMermaidSync) {
    return {
      shouldUpdate: true,
      nextDraft: docMermaidCode || serializeMindMapDocumentToMermaid(doc),
      nextHasUnsavedDraft: false,
    };
  }

  if (!contextChanged && hasUnsavedDraft) {
    return {
      shouldUpdate: false,
      nextDraft: currentDraft,
      nextHasUnsavedDraft: true,
    };
  }

  return {
    shouldUpdate: true,
    nextDraft: serializeMindMapDocumentToMermaid(doc),
    nextHasUnsavedDraft: false,
  };
}

/**
 * Stacking layer of the MindMap Focus overlay. A MindMap hosted inside a Diagram is focused while
 * the Diagram Focus overlay (z-[1000050]) may be open, so it must sit above it; a Page MindMap
 * keeps its original layer.
 */
export function resolveMindMapFocusZIndex(
  nodes: Record<string, NeuroNode>,
  focusPath: string[]
): number {
  return nodes[focusPath[0]]?.type === 'diagram' ? 1000060 : 1000000;
}

export const MindMapFocusModal: React.FC<{
  /** Fills its parent instead of the whole screen, never leaves Focus (the editable conversion preview, #310). */
  embedded?: boolean;
}> = ({ embedded = false }) => {
  const m = useMessages();
  const focusedMindMapId = useProjectStore((s) => s.focusedMindMapId);
  const focusedMindMapPath = useProjectStore((s) => s.focusedMindMapPath);
  const focusedNestedDiagramTarget = useProjectStore(
    (s) => s.focusedNestedDiagramTarget
  );
  const nodes = useProjectStore((s) => s.nodes);
  const themeMode = useProjectStore((s) => s.themeMode);
  const activeMindMapSelection = useProjectStore((s) => s.activeMindMapSelection);
  const setFocusedMindMapId = useProjectStore((s) => s.setFocusedMindMapId);
  const setActiveMindMapSelection = useProjectStore(
    (s) => s.setActiveMindMapSelection
  );
  const setMindMapMode = useProjectStore((s) => s.setMindMapMode);
  const setMindMapAutoLayout = useProjectStore((s) => s.setMindMapAutoLayout);
  const setMindMapViewport = useProjectStore((s) => s.setMindMapViewport);
  const setMindMapTheme = useProjectStore((s) => s.setMindMapTheme);
  const setMindMapTitle = useProjectStore((s) => s.setMindMapTitle);
  const focusMainRootInMindMap = useProjectStore((s) => s.focusMainRootInMindMap);
  const importMermaidIntoMindMap = useProjectStore(
    (s) => s.importMermaidIntoMindMap
  );
  const setMindMapMermaidRawTextOnly = useProjectStore(
    (s) => s.setMindMapMermaidRawTextOnly
  );
  const setMindMapMermaidSync = useProjectStore((s) => s.setMindMapMermaidSync);
  const syncMindMapMermaidCode = useProjectStore(
    (s) => s.syncMindMapMermaidCode
  );

  const bodyRef = useRef<HTMLDivElement>(null);
  const mermaidFileInputRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const skipTitleBlurCommitRef = useRef(false);
  const scaledViewportContextRef = useRef<{
    path: string[];
    pageW: number;
    pageH: number;
    bodyW: number;
    bodyH: number;
  } | null>(null);
  const [bodySize, setBodySize] = useState({ width: 1200, height: 720 });
  const [escArmed, setEscArmed] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [showMermaidPanel, setShowMermaidPanel] = useState(false);
  const [mermaidDraft, setMermaidDraft] = useState('');
  const [mermaidLiveError, setMermaidLiveError] = useState<string | null>(null);
  const [mermaidImportPrompt, setMermaidImportPrompt] = useState<{
    rawText: string;
    error: string;
  } | null>(null);
  const lastEscTimeRef = useRef<number | null>(null);
  const prevContextKeyRef = useRef<string>('');
  const hasUnsavedDraftRef = useRef<boolean>(false);
  const mermaidDraftRef = useRef<string>(mermaidDraft);
  mermaidDraftRef.current = mermaidDraft;

  const effectivePath =
    focusedMindMapPath.length > 0
      ? focusedMindMapPath
      : focusedMindMapId
      ? [focusedMindMapId]
      : [];

  const resolved =
    focusedMindMapId && effectivePath.length > 0
      ? resolveMindMapByPath(nodes, effectivePath)
      : null;

  useEffect(() => {
    const onDismissTransient = () => {
      setShowThemeMenu(false);
    };
    window.addEventListener('creative-neuro:mindmap-dismiss-transient', onDismissTransient);
    return () => {
      window.removeEventListener('creative-neuro:mindmap-dismiss-transient', onDismissTransient);
    };
  }, []);

  useEffect(() => {
    if (!focusedMindMapId || effectivePath.length === 0) {
      lastEscTimeRef.current = null;
      setEscArmed(false);
      setIsEditingTitle(false);
      setShowThemeMenu(false);
      return;
    }

    const el = bodyRef.current;
    if (!el) return;

    const applyEntryViewport = (bodyW: number, bodyH: number) => {
      if (scaledViewportContextRef.current || bodyW <= 0 || bodyH <= 0) return;
      const liveResolved = resolveMindMapByPath(
        useProjectStore.getState().nodes,
        effectivePath
      );
      if (!liveResolved) return;
      const tNode = liveResolved.targetNode;
      const vp = liveResolved.doc.viewport;
      const cardW = tNode.width ?? tNode.measured?.width ?? (effectivePath.length > 1 ? 380 : 520);
      const cardH = tNode.height ?? tNode.measured?.height ?? (effectivePath.length > 1 ? 260 : 340);
      const pageW = Math.max(120, cardW);
      const pageH = Math.max(80, cardH - 40);
      const centerWorldX = (pageW / 2 - vp.x) / (vp.zoom || 1);
      const centerWorldY = (pageH / 2 - vp.y) / (vp.zoom || 1);
      const scaleRatio = Math.min(bodyW / pageW, bodyH / pageH);
      const nextZoom = Math.max(0.2, Math.min(2.5, (vp.zoom || 1) * scaleRatio));
      const nextX = bodyW / 2 - centerWorldX * nextZoom;
      const nextY = bodyH / 2 - centerWorldY * nextZoom;
      scaledViewportContextRef.current = {
        path: [...effectivePath],
        pageW,
        pageH,
        bodyW,
        bodyH,
      };
      setMindMapViewport(effectivePath, { x: nextX, y: nextY, zoom: nextZoom });
    };

    let rafId: number | null = null;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBodySize((prev) =>
          Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.height - rect.height) < 1
            ? prev
            : { width: rect.width, height: rect.height }
        );
        applyEntryViewport(rect.width, rect.height);
      }
    };
    const scheduleUpdateSize = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        updateSize();
      });
    };
    updateSize();

    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleUpdateSize) : null;
    ro?.observe(el);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      ro?.disconnect();
      const ctx = scaledViewportContextRef.current;
      scaledViewportContextRef.current = null;
      if (ctx) {
        const liveResolved = resolveMindMapByPath(
          useProjectStore.getState().nodes,
          ctx.path
        );
        if (liveResolved) {
          const curVp = liveResolved.doc.viewport;
          const curCenterX = (ctx.bodyW / 2 - curVp.x) / (curVp.zoom || 1);
          const curCenterY = (ctx.bodyH / 2 - curVp.y) / (curVp.zoom || 1);
          const invRatio = Math.max(ctx.pageW / ctx.bodyW, ctx.pageH / ctx.bodyH);
          const restoredZoom = Math.max(0.15, Math.min(2.5, (curVp.zoom || 1) * invRatio));
          setMindMapViewport(ctx.path, {
            x: ctx.pageW / 2 - curCenterX * restoredZoom,
            y: ctx.pageH / 2 - curCenterY * restoredZoom,
            zoom: restoredZoom,
          });
        }
      }
    };
  }, [focusedMindMapId, effectivePath.join('::'), setMindMapViewport]);

  useEffect(() => {
    if (!focusedMindMapId) return;
    // The page-level instance stays out of the preview's temporary MindMap; the embedded one handles it (#310).
    if (!embedded && isTemporaryNodeId(focusedMindMapId)) return;

    const onKeyDown = (e: KeyboardEvent) => {
      // Yield to FocusDiagramModal when editing a nested Mermaid diagram on top
      if (focusedNestedDiagramTarget) return;

      const curSel = useProjectStore.getState().activeMindMapSelection;
      const activeEl = document.activeElement as HTMLElement | null;
      const isEditingOtherField = Boolean(
        activeEl &&
          (['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName) ||
            activeEl.isContentEditable ||
            activeEl.closest('.cm-editor'))
      );
      const hasOpenTransientUi = Boolean(
        document.querySelector('[data-mindmap-transient="true"]')
      );
      const hasTransientState = Boolean(
        curSel?.editingItemId ||
          mermaidImportPrompt !== null ||
          isEditingOtherField ||
          hasOpenTransientUi
      );

      // When user is typing inside Boundary/Edge/CodeMirror/transient inputs (not inner node inline input),
      // let those inputs receive Escape cleanly without arming Focus Mode exit.
      if (e.key === 'Escape' && isEditingOtherField && !curSel?.editingItemId) {
        lastEscTimeRef.current = null;
        if (escArmed) setEscArmed(false);
        return;
      }

      const res = handleFocusMindMapKeyDown({
        key: e.key,
        now: Date.now(),
        lastEscTime: lastEscTimeRef.current,
        hasTransientState,
      });

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        lastEscTimeRef.current = res.nextLastEscTime;
        setEscArmed(res.nextLastEscTime !== null);

        if (res.clearTransient) {
          if (mermaidImportPrompt) {
            setMermaidImportPrompt(null);
          } else if (curSel?.editingItemId) {
            setActiveMindMapSelection({
              ...curSel,
              editingItemId: null,
              editingInitialValue: null,
            });
          } else {
            window.dispatchEvent(new CustomEvent('creative-neuro:mindmap-dismiss-transient'));
          }
        } else if (res.shouldClose && !embedded) {
          setFocusedMindMapId(null);
        }
      } else {
        lastEscTimeRef.current = null;
        if (escArmed) setEscArmed(false);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [
    focusedMindMapId,
    focusedNestedDiagramTarget,
    embedded,
    escArmed,
    mermaidImportPrompt,
    setActiveMindMapSelection,
    setFocusedMindMapId,
  ]);

  const docMermaidCode = resolved?.doc.mermaidCode;
  const docMermaidSync = resolved?.doc.mermaidSyncEnabled;
  const docMermaidRaw = resolved?.doc.mermaidRawMode;
  const docNodesRef = resolved?.doc.nodes;
  const docEdgesRef = resolved?.doc.edges;
  const docMainRootRef = resolved?.doc.mainRootId;
  const effectivePathKey = effectivePath.join('::');

  useEffect(() => {
    if (!resolved || !showMermaidPanel) {
      if (!showMermaidPanel) {
        prevContextKeyRef.current = '';
        hasUnsavedDraftRef.current = false;
      }
      return;
    }

    const contextKey = `${focusedMindMapId || ''}::${effectivePathKey}`;
    const contextChanged = contextKey !== prevContextKeyRef.current;
    prevContextKeyRef.current = contextKey;

    const synced = resolveSyncedMermaidDraft({
      doc: resolved.doc,
      currentDraft: mermaidDraftRef.current,
      hasUnsavedDraft: hasUnsavedDraftRef.current,
      contextChanged,
    });
    hasUnsavedDraftRef.current = synced.nextHasUnsavedDraft;
    if (synced.shouldUpdate) {
      setMermaidDraft(synced.nextDraft);
      setMermaidLiveError(null);
    }
  }, [
    focusedMindMapId,
    effectivePathKey,
    showMermaidPanel,
    docMermaidCode,
    docMermaidSync,
    docMermaidRaw,
    docNodesRef,
    docEdgesRef,
    docMainRootRef,
  ]);

  // The editable conversion preview shows its own embedded copy of a temporary MindMap (#310).
  if (!focusedMindMapId || !resolved || (!embedded && isTemporaryNodeId(focusedMindMapId))) {
    return null;
  }

  const isDark = themeMode === 'dark';
  const { targetNode, doc } = resolved;
  const title = targetNode.data?.title || targetNode.data?.label || 'MindMap';

  const handleFit = () => {
    const vp = computeMindMapViewportForFit(
      doc.nodes,
      bodySize.width,
      bodySize.height,
      36
    );
    setMindMapViewport(effectivePath, vp);
  };

  const handleBackToMain = () => {
    focusMainRootInMindMap(effectivePath, bodySize.width, bodySize.height);
  };

  const handleImportMermaidText = (rawText: string) => {
    const res = importMermaidIntoMindMap(effectivePath, rawText);
    if (res.ok) {
      hasUnsavedDraftRef.current = false;
      setMermaidImportPrompt(null);
      setMermaidLiveError(null);
      setMermaidDraft(rawText);
    } else {
      setMermaidImportPrompt({
        rawText,
        error: res.error || 'Invalid Mermaid mindmap syntax.',
      });
    }
  };

  const handleImportMermaidFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    setShowMermaidPanel(true);
    handleImportMermaidText(text);
  };

  const handleMermaidEditorChange = (nextCode: string) => {
    setMermaidDraft(nextCode);
    if (doc.mermaidSyncEnabled) {
      hasUnsavedDraftRef.current = false;
      const syncRes = syncMindMapMermaidCode(effectivePath, nextCode);
      setMermaidLiveError(syncRes.ok ? null : syncRes.error || 'Syntax error');
    } else {
      hasUnsavedDraftRef.current = true;
      setMermaidLiveError(null);
    }
  };

  return (
    <div
      data-testid="mindmap-focus-modal"
      // A MindMap hosted in a Diagram opens above the Diagram Focus overlay (z-[1000050]);
      // a Page MindMap keeps its original layer.
      style={embedded ? undefined : { zIndex: resolveMindMapFocusZIndex(nodes, effectivePath) }}
      className={`${embedded ? 'relative h-full w-full' : 'fixed inset-0'} flex flex-col ${
        isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'
      }`}
    >
      {/* Focus Top Bar */}
      <header
        className={`h-12 shrink-0 px-4 flex items-center justify-between gap-3 border-b ${
          isDark
            ? 'bg-slate-900/95 border-slate-800'
            : 'bg-white/95 border-slate-200'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {effectivePath.length > 1 &&
            effectivePath.slice(0, -1).map((ancestorId, idx) => {
              const ancestorPath = effectivePath.slice(0, idx + 1);
              const ancestorMindMap = resolveMindMapByPath(nodes, ancestorPath);
              // A Diagram ancestor (MindMap hosted in a Diagram) is not a MindMap Focus target:
              // clicking it returns to that Diagram.
              const ancestorDiagram = ancestorMindMap
                ? null
                : resolveDiagramByPath(nodes, ancestorPath);
              const ancestorTitle = ancestorMindMap
                ? ancestorMindMap.targetNode.data?.title || 'MindMap'
                : ancestorDiagram?.hostNode.data?.title ||
                  ancestorDiagram?.hostNode.data?.label ||
                  'Diagram';
              return (
                <React.Fragment key={ancestorId}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!ancestorDiagram) {
                        setFocusedMindMapId(ancestorId, ancestorPath);
                        return;
                      }
                      setFocusedMindMapId(null);
                      // Inside a (nested) Diagram Focus, the breadcrumb returns to that very level
                      const st = useProjectStore.getState();
                      if (st.focusedDiagramId && st.focusedDiagramPath.join('::') !== ancestorPath.join('::')) {
                        st.setFocusedDiagramPath(ancestorPath);
                      }
                    }}
                    className="text-xs font-medium text-indigo-400 hover:underline cursor-pointer truncate max-w-[140px]"
                  >
                    {ancestorTitle}
                  </button>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </React.Fragment>
              );
            })}
          {isEditingTitle ? (
            <input
              ref={titleInputRef}
              type="text"
              autoFocus
              data-testid="mindmap-focus-title-input"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => {
                if (skipTitleBlurCommitRef.current) {
                  skipTitleBlurCommitRef.current = false;
                  return;
                }
                const nextTitle = titleDraft.trim() || 'MindMap';
                setIsEditingTitle(false);
                if (nextTitle !== title) {
                  setMindMapTitle(effectivePath, nextTitle);
                }
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  titleInputRef.current?.blur();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  skipTitleBlurCommitRef.current = true;
                  setIsEditingTitle(false);
                  setTitleDraft(title);
                }
              }}
              className={`text-sm font-bold px-2 py-0.5 rounded border border-cyan-500 outline-none min-w-[140px] max-w-[320px] ${
                isDark ? 'bg-slate-800 text-slate-100' : 'bg-white text-slate-900'
              }`}
            />
          ) : (
            <div className="flex items-center gap-1.5 min-w-0 group/focustitle">
              <span
                data-testid="mindmap-focus-title"
                onDoubleClick={() => {
                  setTitleDraft(title);
                  setIsEditingTitle(true);
                }}
                title={m.mindmap.renameHint}
                className="text-sm font-bold truncate cursor-text"
              >
                {title}
              </span>
              <button
                type="button"
                data-testid="mindmap-focus-title-edit-btn"
                title={m.mindmap.rename}
                onClick={() => {
                  setTitleDraft(title);
                  setIsEditingTitle(true);
                }}
                className="p-1 rounded opacity-0 group-hover/focustitle:opacity-100 hover:bg-slate-500/20 text-slate-400 hover:text-slate-200 transition cursor-pointer shrink-0"
              >
                <Edit3 className="w-3 h-3" />
              </button>
            </div>
          )}
          {escArmed && (
            <span
              data-testid="mindmap-focus-esc-hint"
              className="ml-2 px-2 py-0.5 rounded-full text-[11px] bg-amber-500/20 text-amber-500 border border-amber-500/30"
            >
              {m.mindmap.escAgain}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowMermaidPanel((p) => !p)}
            data-testid="mindmap-focus-mermaid-toggle"
            className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 border cursor-pointer transition ${
              showMermaidPanel
                ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-400'
                : isDark
                ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Mermaid</span>
          </button>

          <label
            className={`px-2 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 border cursor-pointer transition ${
              doc.mermaidSyncEnabled
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-500'
                : isDark
                ? 'bg-slate-800 border-slate-700 text-slate-300'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
            title={m.mindmap.enableSync}
          >
            <input
              type="checkbox"
              checked={Boolean(doc.mermaidSyncEnabled)}
              onChange={(e) =>
                setMindMapMermaidSync(effectivePath, e.target.checked)
              }
              data-testid="mindmap-mermaid-sync-checkbox"
              className="accent-cyan-500 cursor-pointer"
            />
            <span>{m.mindmap.sync}</span>
          </label>

          <button
            type="button"
            onClick={() => setMindMapAutoLayout(effectivePath, !doc.autoLayout)}
            data-testid="mindmap-focus-autolayout-toggle"
            className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 border cursor-pointer transition ${
              doc.autoLayout
                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-500'
                : isDark
                ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>{m.mindmap.autoLayout(Boolean(doc.autoLayout))}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setMindMapMode(
                effectivePath,
                doc.mode === 'reading' ? 'editing' : 'reading'
              )
            }
            data-testid="mindmap-focus-mode-toggle"
            className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 border cursor-pointer transition ${
              doc.mode === 'reading'
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-500'
                : isDark
                ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {doc.mode === 'reading' ? (
              <>
                <BookOpen className="w-3.5 h-3.5" />
                <span>{m.mindmap.readingMode}</span>
              </>
            ) : (
              <>
                <Edit3 className="w-3.5 h-3.5" />
                <span>{m.mindmap.editingMode}</span>
              </>
            )}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowThemeMenu((p) => !p)}
              data-testid="mindmap-focus-theme-toggle"
              className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 border cursor-pointer transition ${
                isDark
                  ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              <span>{m.mindmap.themeButton}</span>
            </button>
            {showThemeMenu && (
              <div data-mindmap-transient="true" className="absolute right-0 top-full mt-1.5 z-50">
                <MindMapThemeMenu
                  doc={doc}
                  isDark={isDark}
                  onSelectTheme={(theme) => setMindMapTheme(effectivePath, theme)}
                  onClose={() => setShowThemeMenu(false)}
                />
              </div>
            )}
          </div>

          {doc.mainRootId && (
            <button
              type="button"
              onClick={handleBackToMain}
              data-testid="mindmap-focus-back-to-main"
              className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 border cursor-pointer transition ${
                isDark
                  ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>{m.mindmap.backToMain}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleFit}
            data-testid="mindmap-focus-fit"
            className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 border cursor-pointer transition ${
              isDark
                ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Scan className="w-3.5 h-3.5" />
            <span>{m.mindmap.fit}</span>
          </button>

          {!embedded && (
          <button
            type="button"
            onClick={() => setFocusedMindMapId(null)}
            data-testid="mindmap-focus-exit"
            className="px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 border border-rose-500/30 cursor-pointer transition"
          >
            <X className="w-3.5 h-3.5" />
            <span>{m.mindmap.exitFocus}</span>
          </button>
          )}
        </div>
      </header>

      {/* Isolated Split Workspace: Optional Left Mermaid Panel + MindMap Viewport Canvas */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {showMermaidPanel && (
          <aside
            data-testid="mindmap-mermaid-panel"
            className={`w-[380px] shrink-0 h-full flex flex-col border-r ${
              isDark
                ? 'bg-slate-900 border-slate-800 text-slate-100'
                : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            <div
              className={`px-3 py-2 flex items-center justify-between gap-2 border-b shrink-0 ${
                isDark ? 'border-slate-800' : 'border-slate-200'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold">{m.mindmap.mermaidMindMap}</span>
                {doc.mermaidRawMode && (
                  <span
                    data-testid="mindmap-mermaid-raw-badge"
                    className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 text-amber-500 border border-amber-500/30"
                  >
                    {m.mindmap.rawText}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  ref={mermaidFileInputRef}
                  type="file"
                  accept=".mmd,.md,.txt,text/plain"
                  onChange={handleImportMermaidFile}
                  data-testid="mindmap-mermaid-file-input"
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => mermaidFileInputRef.current?.click()}
                  data-testid="mindmap-mermaid-import-btn"
                  className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 border cursor-pointer ${
                    isDark
                      ? 'bg-slate-800 border-slate-700 hover:bg-slate-700'
                      : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Upload className="w-3 h-3" />
                  <span>{m.mindmap.importFile}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleImportMermaidText(mermaidDraft)}
                  data-testid="mindmap-mermaid-apply-btn"
                  className="px-2 py-1 rounded text-[11px] font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
                >
                  {m.mindmap.import}
                </button>
              </div>
            </div>

            {mermaidLiveError && (
              <div
                data-testid="mindmap-mermaid-syntax-warning"
                className="px-3 py-1.5 text-[11px] bg-rose-500/15 text-rose-400 border-b border-rose-500/30 shrink-0"
              >
                {mermaidLiveError}
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-hidden">
              <MermaidEditor
                value={mermaidDraft}
                onChange={handleMermaidEditorChange}
                error={mermaidLiveError}
                allowInvalidOnChange={true}
                debounceMs={80}
                isOpen={true}
                className="!static !w-full !h-full !border-0"
              />
            </div>
          </aside>
        )}

        <div ref={bodyRef} className="flex-1 min-h-0 relative overflow-hidden">
          <MindMapViewportCanvas
            mindmapPath={effectivePath}
            doc={doc}
            frameWidth={bodySize.width}
            frameHeight={bodySize.height}
            isDark={isDark}
            isFocusedModal={true}
          />
        </div>

        {/* Syntax Error Dialog on Mermaid Import */}
        {mermaidImportPrompt && (
          <div
            data-testid="mindmap-mermaid-error-dialog"
            className="fixed inset-0 z-[1000040] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div
              className={`w-full max-w-md rounded-2xl border p-5 shadow-2xl flex flex-col gap-3 ${
                isDark
                  ? 'bg-slate-900 border-slate-700 text-slate-100'
                  : 'bg-white border-slate-200 text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2 text-amber-500">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-sm font-bold">{m.mindmap.syntaxErrorTitle}</h3>
              </div>
              <p className="text-xs opacity-80 leading-relaxed">
                {mermaidImportPrompt.error}
              </p>
              <p className="text-xs opacity-70">
                {m.mindmap.syntaxErrorText}
              </p>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  data-testid="mindmap-mermaid-error-cancel"
                  onClick={() => setMermaidImportPrompt(null)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    isDark
                      ? 'bg-slate-800 border-slate-700 hover:bg-slate-700'
                      : 'bg-slate-100 border-slate-300 hover:bg-slate-200'
                  }`}
                >
                  {m.mindmap.cancel}
                </button>
                <button
                  type="button"
                  data-testid="mindmap-mermaid-error-raw"
                  onClick={() => {
                    hasUnsavedDraftRef.current = false;
                    setMindMapMermaidRawTextOnly(
                      effectivePath,
                      mermaidImportPrompt.rawText
                    );
                    setMermaidDraft(mermaidImportPrompt.rawText);
                    setMermaidLiveError(mermaidImportPrompt.error);
                    setMermaidImportPrompt(null);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer"
                >
                  {m.mindmap.displayRaw}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default MindMapFocusModal;
