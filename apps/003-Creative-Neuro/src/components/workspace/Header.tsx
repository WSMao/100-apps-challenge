/**
 * Creative-Neuro Phase 1 All-in-One Web MVP
 * Workspace Top Application Bar (Header)
 *
 * Features:
 * - Project & Active Board title display (a draft is renamed in the Workspace window, #175)
 * - Undo / Redo controls (`Cmd+Z` / `Cmd+Shift+Z`) powered by Zundo temporal store
 * - Integrated Page Auto Layout control (button + Pop-out Menu, shared with Diagram; #115)
 * - Reset to Seed Demo button (restores rich 3-page seed dataset)
 * - Direct File Import button (`.neuro.json`)
 * - Export Modal trigger button
 */

import React, { useState } from 'react';
import {
  Undo2,
  Redo2,
  RotateCcw,
  Download,
  Settings,
  Sparkles,
} from 'lucide-react';
import {
  useProjectStore,
  useTemporal,
} from '../../store/projectStore.ts';
import { resetDatabaseToSeed } from '../../db/index.ts';
import { confirmLeavingCurrentProject } from '../../workspace/leaveDraft.ts';
import { registerExportStore } from '../../utils/exportUtils.ts';
import { ExportModal } from './ExportModal.tsx';
import { SettingsModal } from './SettingsModal.tsx';
import { CloudSyncBadge } from './CloudSyncBadge.tsx';
import { PageTabs } from './PageTabs.tsx';
import { AppLogoMenu } from './AppLogoMenu.tsx';
import { PageAutoLayoutControls } from './PageAutoLayoutControls.tsx';
import { useMessages } from '../../i18n/index.ts';
import { useObservable } from '../../utils/observableValue.ts';
import { aiChatPanelOpen, toggleAiChatPanel } from '../aiChat/aiChatPanelState.ts';

registerExportStore(useProjectStore);

export interface HeaderProps {
  onOpenExport?: () => void;
  onExportClick?: () => void;
  onOpenImport?: () => void;
  showPageTabs?: boolean;
  children?: React.ReactNode;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenExport,
  onExportClick,
  onOpenImport,
  showPageTabs = false,
  children,
}) => {
  const project = useProjectStore((s) => s.project);
  const m = useMessages();
  const boards = useProjectStore((s) => s.boards);
  const pages = useProjectStore((s) => s.pages);
  const nodes = useProjectStore((s) => s.nodes);
  const edges = useProjectStore((s) => s.edges);
  const activePageId = useProjectStore((s) => s.activePageId);
  const undoAction = useProjectStore((s) => s.undo);
  const redoAction = useProjectStore((s) => s.redo);
  const resetToSeed = useProjectStore((s) => s.resetToSeed);
  const themeMode = useProjectStore((s) => s.themeMode);
  const isDark = themeMode === 'dark';

  const { canUndo, canRedo } = useTemporal();
  const isAiChatOpen = useObservable(aiChatPanelOpen);

  const [isInternalExportOpen, setIsInternalExportOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const activeBoard = boards[project.activeBoardId];

  const handleResetDemo = async () => {
    if (!(await confirmLeavingCurrentProject())) return; // #168: it replaces the current project
    try {
      await resetDatabaseToSeed();
    } catch {
      resetToSeed();
    }
  };

  const handleTriggerExport = () => {
    if (onOpenExport) {
      onOpenExport();
    } else if (onExportClick) {
      onExportClick();
    } else {
      setIsInternalExportOpen(true);
    }
  };

  return (
    <>
      <header
        className={`h-14 border-b backdrop-blur-md px-5 flex items-center justify-between gap-3 z-40 shrink-0 select-none transition-colors duration-200 ${
          isDark
            ? 'border-slate-800 bg-slate-900/90 text-slate-100'
            : 'border-slate-200 bg-white/95 text-slate-800 shadow-sm'
        }`}
        data-testid="workspace-header"
      >
        {/* Left: Brand Identity & Project Metadata */}
        <div className="flex items-center gap-3.5 shrink-0 ml-11 sm:ml-12">
          <AppLogoMenu onOpenImport={onOpenImport} />
          <div className="min-w-0 flex items-center">
            <span
              className="text-xs sm:text-sm font-semibold tracking-wide uppercase px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 truncate"
              data-testid="project-title"
            >
              {project.name === 'Creative-Neuro Showcase' || project.name?.startsWith('Creative-Neuro') || !project.name
                ? 'Demo'
                : project.name}
            </span>
            <CloudSyncBadge />
          </div>
        </div>

        {/* Center: Optional Embedded PageTabs or Custom Children */}
        {children ? (
          <div className="flex items-center flex-1 min-w-0 justify-center">{children}</div>
        ) : showPageTabs ? (
          <PageTabs />
        ) : null}

        {/* Right: Undo/Redo, Auto Layout, Reset Seed, Import & Export */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Zundo Undo / Redo */}
          <div className="flex items-center gap-0.5 border border-slate-800 rounded-lg p-0.5 bg-slate-950">
            <button
              type="button"
              onClick={undoAction}
              disabled={!canUndo}
              title={m.header.undo}
              aria-label={m.header.undoLabel}
              className="p-1.5 rounded-md hover:bg-slate-800 text-slate-300 hover:text-white disabled:opacity-35 disabled:pointer-events-none transition"
              data-testid="undo-btn"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={redoAction}
              disabled={!canRedo}
              title={m.header.redo}
              aria-label={m.header.redoLabel}
              className="p-1.5 rounded-md hover:bg-slate-800 text-slate-300 hover:text-white disabled:opacity-35 disabled:pointer-events-none transition"
              data-testid="redo-btn"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          {/* #115: one integrated Auto Layout control (button + Pop-out Menu: Line Jump / Connector / Spacing /
              Floating / Continuous / Layout Direction), shared with the Diagram */}
          <PageAutoLayoutControls isDark={isDark} />

          {/* Reset to Seed Demo */}
          <button
            type="button"
            onClick={handleResetDemo}
            title={m.header.resetDemoTitle}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700/80 transition"
            data-testid="reset-seed-btn"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden lg:inline">{m.header.resetDemo}</span>
          </button>

          {/* Export Modal Trigger */}
          <button
            type="button"
            onClick={handleTriggerExport}
            title={m.header.exportTitle}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm shadow-indigo-500/20 transition cursor-pointer"
            data-testid="export-modal-trigger-btn"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{m.header.export}</span>
          </button>

          {/* AI chat panel toggle (spec #249; also Cmd/Ctrl+J) */}
          <button
            type="button"
            onClick={toggleAiChatPanel}
            title={m.header.aiChatTitle}
            aria-label={m.header.aiChatLabel}
            aria-pressed={isAiChatOpen}
            className={`p-1.5 rounded-lg border transition cursor-pointer ${
              isAiChatOpen
                ? 'bg-indigo-500/20 text-indigo-400 border-indigo-500/40'
                : isDark
                  ? 'bg-slate-800/80 hover:bg-slate-800 text-slate-300 hover:text-white border-slate-700/80'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 border-slate-200'
            }`}
            data-testid="header-ai-chat-btn"
          >
            <Sparkles className="w-4 h-4" />
          </button>

          {/* UI-03: Settings Button - Positioned to the right of Export */}
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            title={m.header.settingsTitle}
            aria-label={m.header.settingsLabel}
            className={`p-1.5 rounded-lg border transition cursor-pointer ${
              isDark
                ? 'bg-slate-800/80 hover:bg-slate-800 text-slate-300 hover:text-white border-slate-700/80'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 border-slate-200'
            }`}
            data-testid="header-settings-btn"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Settings Modal (UI-03, PM-01, PM-02, UI-04) */}
      {isSettingsOpen && (
        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
        />
      )}

      {isInternalExportOpen && (
        <ExportModal
          isOpen={isInternalExportOpen}
          onClose={() => setIsInternalExportOpen(false)}
        />
      )}
    </>
  );
};

export default Header;
