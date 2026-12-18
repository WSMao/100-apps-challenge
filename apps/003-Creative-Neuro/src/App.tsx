/**
 * Creative-Neuro — Phase 1 All-in-One Web MVP
 * Root Application Shell assembling all 5 Architectural Layers:
 * - Layer 1: Zustand + Immer + Zundo Store & Dexie.js v4 IndexedDB Persistence
 * - Layer 2: Mermaid AST Reconciliation, ELKjs Hybrid Layout, AABB Smart Placement & SVG Line Jumps
 * - Layer 3: @xyflow/react v12 Infinite Canvas, Shape/Text/Frame/Diagram Nodes, FreehandOverlay & JumpConnectorEdge
 * - Layer 4: CodeMirror 6 Mermaid Editor & Split-Screen FocusDiagramModal
 * - Layer 5: Workspace Header, Multi-Page Tabs, Floating Toolbar, Global Shortcuts & Multi-Format Pako Exporter
 */

import React, { useEffect, useState } from 'react';
import type { ShapeType } from './types/index.ts';
import { db, ensureSeeded, getCloudAssets, getCloudRepository, hasPendingAutoSave } from './db/index.ts';
import { purgeExpiredDrafts, trackOpenProject } from './workspace/drafts.ts';
import { sweepUnreferencedAssets, sweepUnreferencedCloudFiles } from './workspace/assetCleanup.ts';
import { trackRecentProjects } from './workspace/recentProjects.ts';
import { collectAssetIdsFromNode } from './utils/pageClipboard.ts';
import { getProjectTabs, useProjectTabStatus } from './workspace/projectTabs.ts';
import { getProjectFiles } from './workspace/projectFiles.ts';
import { getCloudSync } from './cloud/cloudSync.ts';
import { warnBeforeClosingEditedDraft } from './workspace/leaveDraft.ts';
import { AiChatPanel } from './components/aiChat/AiChatPanel.tsx';
import { AiChatShortcut } from './components/aiChat/AiChatShortcut.tsx';
import { LinkNotices } from './components/workspace/LinkNotices.tsx';
import { UploadNotices } from './components/workspace/UploadNotices.tsx';
import { ConflictNotices } from './components/workspace/ConflictNotices.tsx';
import { LeaveDraftDialog } from './components/workspace/LeaveDraftDialog.tsx';
import { GenerateImageDialog } from './components/aiImage/GenerateImageDialog.tsx';
import { EditImageDialog } from './components/aiImage/EditImageDialog.tsx';
import { CompareImagesDialog } from './components/aiImage/CompareImagesDialog.tsx';
import { watchConversionImages } from './imageToGraphic/index.ts'; // #308
import { ConvertPreviewDialog } from './components/imageToGraphic/ConvertPreviewDialog.tsx'; // #305
import { ReplacePendingImageDialog } from './components/aiImage/ReplacePendingImageDialog.tsx';
import {
  ProjectFileShortcuts,
  SaveNotices,
} from './components/workspace/ProjectFileControls.tsx';
import { useProjectStore } from './store/projectStore.ts';
import { Canvas } from './components/canvas/Canvas.tsx';
import { Header } from './components/workspace/Header.tsx';
import { Toolbar } from './components/workspace/Toolbar.tsx';
import { ShortcutsHandler } from './components/workspace/ShortcutsHandler.tsx';
import { ExportModal } from './components/workspace/ExportModal.tsx';
import { messages, useMessages } from './i18n/index.ts';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}
interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class CanvasErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  handleRecover = () => {
    this.setState({ hasError: false, error: null });
  };

  handleKeyDown = (e: KeyboardEvent) => {
    if (this.state.hasError && e.key === 'Enter') {
      e.preventDefault();
      this.handleRecover();
    }
  };

  componentDidMount() {
    window.addEventListener('keydown', this.handleKeyDown);
  }

  componentWillUnmount() {
    window.removeEventListener('keydown', this.handleKeyDown);
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Canvas Error Boundary Caught Error:', error, errorInfo);
    try {
      fetch('/api/log-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: error.message,
          stack: error.stack,
          componentStack: errorInfo.componentStack,
        }),
      });
    } catch {}
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full p-8 bg-slate-900 text-rose-400 font-mono text-sm overflow-auto z-50 flex flex-col items-center justify-center text-center">
          <div className="max-w-2xl bg-slate-950 p-6 rounded-2xl border border-rose-500/30 shadow-2xl">
            <h2 className="text-xl font-bold text-rose-500 mb-2">
              {messages().app.errorTitle}
            </h2>
            <div className="text-slate-300 text-xs mb-4">
              <strong>{messages().app.errorMessage}</strong> {this.state.error?.message}
            </div>
            <pre className="text-[11px] text-slate-400 bg-slate-900 p-3 rounded-lg overflow-x-auto text-left max-h-60 whitespace-pre-wrap mb-4">
              {this.state.error?.stack}
            </pre>
            <button
              autoFocus
              onClick={this.handleRecover}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg font-medium cursor-pointer transition focus:ring-2 focus:ring-rose-400 focus:outline-none"
            >
              {messages().app.recover}
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const m = useMessages();
  const [isExportOpen, setIsExportOpen] = useState(false);
  const tabStatus = useProjectTabStatus();
  /** This tab has opened its project. */
  const projectReady = tabStatus.kind === 'editing';

  const selectedNodeIds = useProjectStore((s) => s.selectedNodeIds);
  const toolMode = useProjectStore((s) => s.toolMode);
  const toolFeedback = useProjectStore((s) => s.toolFeedback);
  const setToolFeedback = useProjectStore((s) => s.setToolFeedback);
  const activePageId = useProjectStore((s) => s.activePageId);
  const pages = useProjectStore((s) => s.pages);
  const themeMode = useProjectStore((s) => s.themeMode);
  const isDark = themeMode === 'dark';
  const activePage = pages[activePageId];

  // #308: deleting an Image ends its conversion job.
  useEffect(() => watchConversionImages(useProjectStore), []);

  useEffect(() => {
    void (async () => {
      try {
        await ensureSeeded();
        void getCloudSync()?.resume(); // upload what an earlier visit left unsynced (#323)
        const tabs = await getProjectTabs();
        trackRecentProjects(tabs, db); // #138
        // Start writing file projects back before the first edit can happen (#136).
        await getProjectFiles();
        await tabs.openInitialProject();
        // Closing the tab with an edited draft gets the browser's "leave site?" warning (#137).
        await warnBeforeClosingEditedDraft();
        // A closed draft counts down from when it was last open here (#139).
        const tracker = trackOpenProject(useProjectStore, db);
        window.addEventListener('pagehide', () => void tracker.recordNow());
        // Expired drafts go at start-up, except any draft some tab has open (#139).
        await purgeExpiredDrafts(db, {
          isOpen: async (projectId) =>
            projectId === useProjectStore.getState().project.id || (await tabs.isOpenElsewhere(projectId)),
        });
        // Images no project uses any more (#128); skipped while other tabs are open.
        const referencedInMemory = () => {
          const inThisTab = new Set<string>();
          Object.values(useProjectStore.getState().nodes).forEach((node) => collectAssetIdsFromNode(node, inThisTab));
          return inThisTab;
        };
        await sweepUnreferencedAssets(db, { referencedInMemory, otherTabsOpen: () => tabs.otherTabsOpen() });
        // The same for cloud images, only when nothing is waiting to be saved or uploaded.
        const cloud = getCloudRepository();
        const cloudStore = getCloudAssets();
        if (cloud && cloudStore) {
          try {
            await sweepUnreferencedCloudFiles(db, {
              store: cloudStore,
              cloud,
              referencedInMemory,
              otherTabsOpen: () => tabs.otherTabsOpen(),
              isIdle: () => !hasPendingAutoSave() && !getCloudSync()?.hasUnsynced(),
            });
          } catch (error) {
            console.warn('[Workspace] Cloud image cleanup skipped:', error); // never costs the user their project
          }
        }
      } catch (error) {
        console.warn('[Workspace] Could not open a project from IndexedDB; showing the demo.', error);
        useProjectStore.getState().resetToSeed();
      }
    })();
  }, []);

  useEffect(() => {
    if (!toolFeedback) return;
    const timer = window.setTimeout(() => {
      setToolFeedback(null);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [toolFeedback, setToolFeedback]);

  return (
    <div
      className={`flex flex-col w-screen h-screen font-sans select-none overflow-hidden transition-colors duration-200 ${
        isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'
      }`}
      data-testid="creative-neuro-app"
      data-db-ready={projectReady ? 'true' : 'false'}
    >
      <ProjectFileShortcuts />
      <AiChatShortcut />
      <SaveNotices />
      <LinkNotices />
      <UploadNotices />
      <ConflictNotices />
      <LeaveDraftDialog />
      <GenerateImageDialog />
      {/* #288 pending new image */}
      <CompareImagesDialog />
      <ConvertPreviewDialog />
      <ReplacePendingImageDialog />
      {/* #289 edit with AI */}
      <EditImageDialog />

      {/* Global Keyboard Shortcuts Controller */}
      <ShortcutsHandler />

      {/* Top Workspace Bar with Multi-Page Tabs, Undo/Redo, Auto Layout, Import & Export */}
      <Header
        showPageTabs={true}
        onOpenExport={() => setIsExportOpen(true)}
      />

      {/* Main Interactive Canvas & Floating Toolbars */}
      <div className="flex-1 flex relative overflow-hidden">
        {/* Left Floating Tool Mode Sidebar */}
        <Toolbar />

        {/* Infinite Hybrid Canvas (React Flow v12 + FreehandOverlay + FocusDiagramModal) */}
        <main
          className={`flex-1 h-full relative overflow-hidden transition-colors duration-200 ${
            isDark ? 'bg-slate-950' : 'bg-slate-100'
          }`}
        >
          <CanvasErrorBoundary>
            <Canvas />
          </CanvasErrorBoundary>

          {toolFeedback && (() => {
            const hasCursorPos =
              typeof toolFeedback.x === 'number' && typeof toolFeedback.y === 'number';
            const maxLeft = typeof window !== 'undefined' ? window.innerWidth - 180 : 800;
            const maxTop = typeof window !== 'undefined' ? window.innerHeight - 48 : 600;
            const cursorStyle = hasCursorPos
              ? {
                  left: `${Math.max(12, Math.min(maxLeft, toolFeedback.x! + 14))}px`,
                  top: `${Math.max(12, Math.min(maxTop, toolFeedback.y! - 32))}px`,
                }
              : undefined;
            return (
              <div
                data-testid="tool-feedback-toast"
                role="status"
                aria-live="polite"
                style={cursorStyle}
                className={`pointer-events-none ${
                  hasCursorPos ? 'fixed' : 'absolute top-4 left-1/2 -translate-x-1/2'
                } z-[1000050] flex items-center gap-2 px-3.5 py-1.5 rounded-full border backdrop-blur-md text-xs font-semibold shadow-lg transition-all ${
                  isDark
                    ? 'bg-slate-900/95 border-indigo-500/40 text-indigo-300 shadow-black/50'
                    : 'bg-white/95 border-indigo-200 text-indigo-700 shadow-slate-300/40'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                <span>{toolFeedback.message}</span>
              </div>
            );
          })()}

          {/* UI-02: Bottom-Left Quick Shortcut HUD (moved from Bottom-Right) */}
          <div
            className={`pointer-events-none absolute bottom-3 left-16 md:left-20 z-10 hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl border backdrop-blur-md text-[11px] shadow-lg transition-colors duration-200 ${
              isDark
                ? 'bg-slate-900/85 border-slate-800/90 text-slate-400'
                : 'bg-white/90 border-slate-200 text-slate-600 shadow-slate-200/50'
            }`}
          >
            <span>
              {m.hud.mode} <strong className="text-indigo-500 uppercase">{toolMode}</strong>
            </span>
            <span className={isDark ? 'text-slate-700' : 'text-slate-300'}>|</span>
            <span>
              <kbd
                className={`px-1 py-0.5 rounded font-mono text-[10px] ${
                  isDark ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700 border border-slate-200'
                }`}
              >
                Tab
              </kbd>{' '}
              {m.hud.child}
            </span>
            <span>
              <kbd
                className={`px-1 py-0.5 rounded font-mono text-[10px] ${
                  isDark ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700 border border-slate-200'
                }`}
              >
                Enter
              </kbd>{' '}
              {m.hud.sibling}
            </span>
            <span>
              <kbd
                className={`px-1 py-0.5 rounded font-mono text-[10px] ${
                  isDark ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700 border border-slate-200'
                }`}
              >
                ⌥+↑↓←→
              </kbd>{' '}
              {m.hud.fourWay}
            </span>
            <span>
              <kbd
                className={`px-1 py-0.5 rounded font-mono text-[10px] ${
                  isDark ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700 border border-slate-200'
                }`}
              >
                ⌘Z
              </kbd>{' '}
              {m.hud.undo}
            </span>
            {selectedNodeIds.length > 0 && (
              <>
                <span className={isDark ? 'text-slate-700' : 'text-slate-300'}>|</span>
                <span className="text-emerald-500 font-medium">
                  {m.hud.selected(selectedNodeIds.length)}
                </span>
              </>
            )}
            {activePage && (
              <>
                <span className={isDark ? 'text-slate-700' : 'text-slate-300'}>|</span>
                <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>
                  {activePage.nodeIds.length} nodes • {activePage.edgeIds.length} edges
                </span>
              </>
            )}
          </div>
        </main>

        {/* AI chat panel (spec #249): beside the canvas, which stays usable */}
        <AiChatPanel />
      </div>

      {/* Multi-Format Export & Drag-and-Drop Lossless Import Modal */}
      {isExportOpen && (
        <ExportModal
          isOpen={isExportOpen}
          onClose={() => setIsExportOpen(false)}
        />
      )}
    </div>
  );
}
