import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  FolderPlus,
  FolderKanban,
  FilePlus,
  FileInput,
  Plus,
  X,
  AlertCircle,
  Check,
  ChevronDown,
  Upload,
  FolderOpen,
} from 'lucide-react';
import logoImg from '../../../assets/logo_circle.png';
import { useProjectStore } from '../../store/projectStore.ts';
import { getProjectTabs, useProjectTabStatus } from '../../workspace/projectTabs.ts';
import { notify } from '../../workspace/notify.ts';
import { confirmLeavingCurrentProject } from '../../workspace/leaveDraft.ts';
import { getProjectFiles, projectNameFromFileName } from '../../workspace/projectFiles.ts';
import { openProjectInNewTab } from '../../workspace/workspaceNavigation.ts';
import {
  importProjectFromJson,
  applyImportedProjectToStore,
  importPagesFromPayloadToStore,
  registerExportStore,
  type UnifiedExportPayload,
} from '../../utils/exportUtils.ts';
import { ImportPageModal } from './ImportPageModal.tsx';
import { DraftsPanel } from './DraftsPanel.tsx';
import { RecentProjectsPanel } from './RecentProjectsPanel.tsx';
import { HomePanel } from './HomeFolderControls.tsx';
import { WorkspaceSelectionProvider } from './WorkspaceSelection.tsx';

registerExportStore(useProjectStore);

/**
 * Resolves a new project name:
 * - If user typed a custom name and it's a duplicate -> returns error
 * - If user left empty or "untitled": auto-increments if "untitled" already exists
 */
export function resolveProjectName(
  input: string,
  existingNames: string[]
): { finalName: string | null; error: string | null } {
  const trimmed = input.trim();
  const lowerExisting = new Set(existingNames.map((n) => n.trim().toLowerCase()));

  // 1. If user typed a custom non-default name
  if (trimmed && trimmed.toLowerCase() !== 'untitled') {
    if (lowerExisting.has(trimmed.toLowerCase())) {
      return {
        finalName: null,
        error: 'A project with this name already exists. Choose another name.',
      };
    }
    return { finalName: trimmed, error: null };
  }

  // 2. Default or empty input -> "untitled", auto-increment if duplicate
  if (!lowerExisting.has('untitled')) {
    return { finalName: 'untitled', error: null };
  }

  let counter = 1;
  while (lowerExisting.has(`untitled${counter}`)) {
    counter++;
  }
  return { finalName: `untitled${counter}`, error: null };
}

export interface AppLogoMenuProps {
  onOpenImport?: () => void;
}

export const AppLogoMenu: React.FC<AppLogoMenuProps> = ({ onOpenImport }) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState(false);
  const [isWorkspaceModalOpen, setIsWorkspaceModalOpen] = useState(false);
  const [importPagePayload, setImportPagePayload] = useState<UnifiedExportPayload | null>(null);
  const [selectedImportPageIds, setSelectedImportPageIds] = useState<string[]>([]);
  const [isImportingPages, setIsImportingPages] = useState(false);

  const [projectNameInput, setProjectNameInput] = useState('untitled');
  const [inputError, setInputError] = useState<string | null>(null);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const workspaceListRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importPageInputRef = useRef<HTMLInputElement | null>(null);

  const themeMode = useProjectStore((s) => s.themeMode);
  const isDark = themeMode === 'dark';
  /** Open from File has the look of New Project (#174). */
  const headerButton =
    'px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-lg shadow-indigo-500/20 cursor-pointer transition';

  const availableProjects = useProjectStore((s) => s.availableProjects);
  // The project open in this tab; none right after it was deleted here (#172).
  const tabStatus = useProjectTabStatus();
  const currentProjectId = tabStatus.kind === 'editing' ? tabStatus.projectId : '';

  const createProject = async (name: string) => {
    if (!(await confirmLeavingCurrentProject())) return; // #137
    await (await getProjectTabs()).createProject(name);
  };

  /** Opens a project in this tab; a project being edited in another tab is brought to the front instead. */
  /** Resolves to whether this tab now shows `projectId`. */
  const switchProject = async (projectId: string): Promise<boolean> => {
    if (projectId === currentProjectId) return true;
    if (!(await confirmLeavingCurrentProject())) return false; // #137
    const tabs = await getProjectTabs();
    if ((await tabs.openProject(projectId)).status === 'not-found') {
      notify('Project not found');
      return false;
    }
    return true;
  };

  /** 從檔案開啟 from the Workspace window (#141, #174). */
  const openFileFromWorkspace = async () => {
    if (!(await confirmLeavingCurrentProject())) return; // #137
    const result = await (await getProjectFiles()).open();
    if (result === 'opened') setIsWorkspaceModalOpen(false);
  };

  /**
   * After the open project was deleted (#172) this tab has none: closing the Workspace without
   * choosing starts a new empty draft, and cancelling 新增專案 goes back to the Workspace.
   */
  const hasNoProject = async () => (await getProjectTabs()).getStatus().kind === 'no-project';

  const closeWorkspace = async () => {
    setIsWorkspaceModalOpen(false);
    if (await hasNoProject()) {
      const { finalName } = resolveProjectName('', useProjectStore.getState().availableProjects.map((p) => p.name));
      await createProject(finalName ?? 'untitled');
    }
  };

  const closeNewProjectModal = async () => {
    setIsNewProjectModalOpen(false);
    if (await hasNoProject()) setIsWorkspaceModalOpen(true);
  };

  const addPage = useProjectStore((s) => s.addPage);

  const existingProjectNames = useMemo(
    () => availableProjects.map((p) => p.name),
    [availableProjects]
  );

  // Close dropdown on outside click
  useEffect(() => {
    if (!isMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as HTMLElement)) {
        setIsMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [isMenuOpen]);

  // Validate on input change
  const handleInputChange = (val: string) => {
    setProjectNameInput(val);
    const trimmed = val.trim();
    if (trimmed && trimmed.toLowerCase() !== 'untitled') {
      const isDup = existingProjectNames.some(
        (n) => n.trim().toLowerCase() === trimmed.toLowerCase()
      );
      if (isDup) {
        setInputError('A project with this name already exists. Choose another name.');
      } else {
        setInputError(null);
      }
    } else {
      setInputError(null);
    }
  };

  const handleOpenNewProject = () => {
    setIsMenuOpen(false);
    setProjectNameInput('untitled');
    setInputError(null);
    setIsNewProjectModalOpen(true);
  };

  const handleOpenWorkspace = () => {
    setIsMenuOpen(false);
    setIsWorkspaceModalOpen(true);
  };

  const handleCreateNewPage = () => {
    setIsMenuOpen(false);
    addPage();
  };

  const handleTriggerImportPage = () => {
    setIsMenuOpen(false);
    if (importPageInputRef.current) {
      importPageInputRef.current.value = '';
      importPageInputRef.current.click();
    }
  };

  const handleImportPageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const fileName = file.name.toLowerCase();
      if (!fileName.endsWith('.neuro.json') && !fileName.endsWith('.json')) {
        alert('Unsupported file format. Please upload a .neuro.json file.');
        return;
      }
      const text = await file.text();
      const parsed = importProjectFromJson(text);
      setSelectedImportPageIds([]);
      setImportPagePayload(parsed);
    } catch (err) {
      console.error('[AppLogoMenu] Failed to parse file for Import Page:', err);
      alert('Failed to parse project file. Ensure it is a valid Creative-Neuro export.');
    }
  };

  const handleToggleImportPage = (pageId: string) => {
    setSelectedImportPageIds((prev) =>
      prev.includes(pageId) ? prev.filter((id) => id !== pageId) : [...prev, pageId]
    );
  };

  const handleToggleAllImportPages = () => {
    if (!importPagePayload) return;
    const allIds = Object.keys(importPagePayload.pages || {});
    setSelectedImportPageIds((prev) => (prev.length === allIds.length ? [] : allIds));
  };

  const handleConfirmImportPages = async () => {
    if (!importPagePayload || selectedImportPageIds.length === 0 || isImportingPages) return;
    setIsImportingPages(true);
    try {
      await importPagesFromPayloadToStore(importPagePayload, selectedImportPageIds);
      setImportPagePayload(null);
      setSelectedImportPageIds([]);
    } catch (err) {
      console.error('[AppLogoMenu] Failed to import selected pages:', err);
      alert('Failed to import selected pages.');
    } finally {
      setIsImportingPages(false);
    }
  };

  const handleTriggerImport = () => {
    setIsMenuOpen(false);
    if (onOpenImport) {
      onOpenImport();
      return;
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const fileName = file.name.toLowerCase();
      let importedProject: any = null;

      if (fileName.endsWith('.neuro.json') || fileName.endsWith('.json')) {
        const text = await file.text();
        const importedProject = importProjectFromJson(text);
        // A project read from a file is named after the file (#173).
        importedProject.name = importedProject.project.name = projectNameFromFileName(file.name);
        if (!(await confirmLeavingCurrentProject())) return; // #137
        applyImportedProjectToStore(importedProject);
      } else {
        alert('Unsupported file format. Please upload a .neuro.json file.');
        return;
      }
    } catch (err) {
      console.error('[AppLogoMenu] Failed to import project file:', err);
      alert('Failed to parse project file. Ensure it is a valid Creative-Neuro export.');
    }
  };

  const handleConfirmCreateProject = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const { finalName, error } = resolveProjectName(
      projectNameInput,
      existingProjectNames
    );
    if (error || !finalName) {
      setInputError(error || 'Invalid project name');
      return;
    }

    void createProject(finalName);
    setIsNewProjectModalOpen(false);
    setProjectNameInput('untitled');
    setInputError(null);
  };

  return (
    <div className="relative inline-block ml-1" ref={menuRef}>
      {/* Top-Left Logo Button */}
      <button
        type="button"
        onClick={() => setIsMenuOpen((prev) => !prev)}
        title="Application Menu (Click to open)"
        aria-label="Application Menu"
        aria-expanded={isMenuOpen}
        className={`w-12 h-12 rounded-full overflow-hidden border flex items-center justify-center p-0.5 transition cursor-pointer select-none ${
          isMenuOpen
            ? 'ring-2 ring-indigo-500 border-indigo-400'
            : isDark
            ? 'bg-slate-950/80 border-slate-800 hover:border-slate-700 hover:bg-slate-900'
            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
        }`}
        data-testid="top-left-logo-btn"
      >
        <img
          src={logoImg}
          alt="Creative-Neuro Logo"
          className="w-full h-full object-cover  pointer-events-none drop-shadow-md scale-120"
        />
      </button>

      {/* Hidden File Import Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.neuro.json"
        onChange={handleFileImport}
        className="hidden"
        data-testid="header-import-input"
      />

      {/* Hidden Import Page File Input */}
      <input
        ref={importPageInputRef}
        type="file"
        accept=".json,.neuro.json"
        onChange={handleImportPageFileChange}
        className="hidden"
        data-testid="import-page-file-input"
      />

      {/* Dropdown Menu */}
      {isMenuOpen && (
        <div
          className={`absolute left-0 top-12 w-52 py-1.5 rounded-2xl shadow-2xl backdrop-blur-md border z-[100] transition-all select-none ${
            isDark
              ? 'bg-slate-900/95 border-slate-800 text-slate-100'
              : 'bg-white/95 border-slate-200 text-slate-800 shadow-slate-300/40'
          }`}
          data-testid="logo-dropdown-menu"
        >
          {/* 1. New Project */}
          <button
            type="button"
            onClick={handleOpenNewProject}
            className={`w-full px-3.5 py-2 flex items-center gap-2.5 text-xs font-medium cursor-pointer transition text-left ${
              isDark
                ? 'hover:bg-slate-800 text-slate-200 hover:text-white'
                : 'hover:bg-slate-100 text-slate-700 hover:text-slate-900'
            }`}
            data-testid="menu-new-project-btn"
          >
            <FolderPlus className="w-4 h-4 text-indigo-400 shrink-0" />
            <span>New Project</span>
          </button>

          {/* 2. Workspace */}
          <button
            type="button"
            onClick={handleOpenWorkspace}
            className={`w-full px-3.5 py-2 flex items-center gap-2.5 text-xs font-medium cursor-pointer transition text-left ${
              isDark
                ? 'hover:bg-slate-800 text-slate-200 hover:text-white'
                : 'hover:bg-slate-100 text-slate-700 hover:text-slate-900'
            }`}
            data-testid="menu-workspace-btn"
          >
            <FolderKanban className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>Workspace</span>
          </button>

          <div
            className={`my-1 h-px ${
              isDark ? 'bg-slate-800/80' : 'bg-slate-100'
            }`}
          />

          {/* 3. New Page */}
          <button
            type="button"
            onClick={handleCreateNewPage}
            className={`w-full px-3.5 py-2 flex items-center gap-2.5 text-xs font-medium cursor-pointer transition text-left ${
              isDark
                ? 'hover:bg-slate-800 text-slate-200 hover:text-white'
                : 'hover:bg-slate-100 text-slate-700 hover:text-slate-900'
            }`}
            data-testid="menu-new-page-btn"
          >
            <FilePlus className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>New Page</span>
          </button>

          {/* 4. Import Page */}
          <button
            type="button"
            onClick={handleTriggerImportPage}
            className={`w-full px-3.5 py-2 flex items-center gap-2.5 text-xs font-medium cursor-pointer transition text-left ${
              isDark
                ? 'hover:bg-slate-800 text-slate-200 hover:text-white'
                : 'hover:bg-slate-100 text-slate-700 hover:text-slate-900'
            }`}
            data-testid="menu-import-page-btn"
          >
            <FileInput className="w-4 h-4 text-teal-400 shrink-0" />
            <span>Import Page</span>
          </button>

          {/* 5. Open Project */}
          <button
            type="button"
            onClick={handleTriggerImport}
            className={`w-full px-3.5 py-2 flex items-center gap-2.5 text-xs font-medium cursor-pointer transition text-left ${
              isDark
                ? 'hover:bg-slate-800 text-slate-200 hover:text-white'
                : 'hover:bg-slate-100 text-slate-700 hover:text-slate-900'
            }`}
            data-testid="menu-import-project-btn"
          >
            <Upload className="w-4 h-4 text-sky-400 shrink-0" />
            <span>Open Project</span>
          </button>
        </div>
      )}

      {/* Modal 1: New Project Modal */}
      {isNewProjectModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[999999] flex flex-col items-center justify-start pt-24 pb-8 px-4 bg-black/60 backdrop-blur-sm select-none overflow-y-auto"
            onClick={() => void closeNewProjectModal()}
          >
            <div
              className={`w-full max-w-lg rounded-2xl shadow-2xl border overflow-hidden p-6 sm:p-7 space-y-4 transition-all ${
                isDark
                  ? 'bg-slate-900 border-slate-800 text-slate-100'
                  : 'bg-white border-slate-200 text-slate-800'
              }`}
              onClick={(e) => e.stopPropagation()}
              data-testid="new-project-modal"
            >
              <div className="flex items-center justify-between border-b pb-3 border-slate-800/60">
                <div className="flex items-center gap-2">
                  <FolderPlus className="w-5 h-5 text-indigo-400" />
                  <h3 className="font-semibold text-base">Create New Project</h3>
                </div>
                <button
                  type="button"
                  onClick={() => void closeNewProjectModal()}
                  className={`p-1.5 rounded-lg transition cursor-pointer ${
                    isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-100 text-slate-500'
                  }`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleConfirmCreateProject} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    Project Name
                  </label>
                  <input
                    type="text"
                    value={projectNameInput}
                    onChange={(e) => handleInputChange(e.target.value)}
                    placeholder="untitled"
                    autoFocus
                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm border focus:outline-none focus:ring-2 ${
                      inputError
                        ? 'border-rose-500 focus:ring-rose-500/30'
                        : 'border-slate-700 focus:ring-indigo-500'
                    } ${
                      isDark
                        ? 'bg-slate-950 text-slate-100'
                        : 'bg-slate-50 text-slate-900'
                    }`}
                    data-testid="new-project-name-input"
                  />
                  {inputError && (
                    <div
                      className="flex items-center gap-1.5 text-xs text-rose-400 mt-2 font-medium"
                      data-testid="project-name-warning"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{inputError}</span>
                    </div>
                  )}
                  {!inputError && (
                    <p className="text-[11px] text-slate-400 mt-1.5">
                      Defaults to &quot;untitled&quot;. If that name is taken, a number is added (e.g. &quot;untitled1&quot;).
                    </p>
                  )}
                </div>

                <div className="flex justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => void closeNewProjectModal()}
                    className={`px-4 py-2 rounded-xl text-xs font-medium cursor-pointer transition ${
                      isDark
                        ? 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={Boolean(inputError)}
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:pointer-events-none text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-lg shadow-indigo-500/20 cursor-pointer transition"
                    data-testid="create-project-confirm-btn"
                  >
                    <Plus className="w-4 h-4" />
                    Create
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Modal 2: Workspace Projects Modal */}
      {isWorkspaceModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[999999] flex flex-col items-center justify-start pt-20 pb-8 px-4 overflow-y-auto bg-black/60 backdrop-blur-sm select-none"
            onClick={() => void closeWorkspace()}
          >
            <div
              className={`w-full max-w-3xl rounded-3xl shadow-2xl border overflow-hidden p-6 sm:p-8 space-y-5 max-h-[calc(100vh-110px)] flex flex-col transition-all ${
                isDark
                  ? 'bg-slate-900 border-slate-800 text-slate-100 shadow-black/80'
                  : 'bg-white border-slate-200 text-slate-800 shadow-slate-400/30'
              }`}
              onClick={(e) => e.stopPropagation()}
              data-testid="workspace-projects-modal"
            >
              <div className="flex items-center justify-between border-b pb-4 border-slate-800/60 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-400">
                    <FolderKanban className="w-5 h-5 sm:w-6 sm:h-6" />
                  </div>
                  <div>
                    <h3 className="font-bold text-base sm:text-lg">
                      Workspace Projects
                    </h3>
                    <p className="text-xs text-slate-400">
                      Home, Recent and Drafts
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void openFileFromWorkspace()}
                    className={headerButton}
                    data-testid="workspace-open-file"
                  >
                    <FolderOpen className="w-4 h-4" />
                    Open from File
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsWorkspaceModalOpen(false);
                      handleOpenNewProject();
                    }}
                    className={headerButton}
                    data-testid="workspace-new-project"
                  >
                    <Plus className="w-4 h-4" />
                    New Project
                  </button>
                  <button
                    type="button"
                    onClick={() => void closeWorkspace()}
                    aria-label="Close"
                    className={`p-2 rounded-xl transition cursor-pointer ${
                      isDark ? 'hover:bg-slate-800 text-slate-400 hover:text-white' : 'hover:bg-slate-100 text-slate-500 hover:text-slate-900'
                    }`}
                    data-testid="workspace-close"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <WorkspaceSelectionProvider containerRef={workspaceListRef}>
                <div ref={workspaceListRef} className="overflow-y-auto space-y-2.5 flex-1 pr-1.5 py-1">
                  <HomePanel
                    isDark={isDark}
                    currentProjectId={currentProjectId}
                    onOpened={() => setIsWorkspaceModalOpen(false)}
                  />

                  <RecentProjectsPanel
                    isDark={isDark}
                    currentProjectId={currentProjectId}
                    onOpened={() => setIsWorkspaceModalOpen(false)}
                  />

                  <DraftsPanel
                    isDark={isDark}
                    currentProjectId={currentProjectId}
                    onOpen={(projectId, newTab) => {
                      if (newTab) {
                        openProjectInNewTab(projectId); // #141
                        return;
                      }
                      // Close only once it opened: cancelled or not found keeps the window (#178).
                      void switchProject(projectId).then((opened) => opened && setIsWorkspaceModalOpen(false));
                    }}
                  />
                </div>
              </WorkspaceSelectionProvider>
            </div>
          </div>,
          document.body
        )}

      <ImportPageModal
        isOpen={Boolean(importPagePayload)}
        isDark={isDark}
        payload={importPagePayload}
        selectedPageIds={selectedImportPageIds}
        isImporting={isImportingPages}
        onTogglePage={handleToggleImportPage}
        onToggleAll={handleToggleAllImportPages}
        onConfirm={handleConfirmImportPages}
        onClose={() => {
          setImportPagePayload(null);
          setSelectedImportPageIds([]);
        }}
      />
    </div>
  );
};

