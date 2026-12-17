/**
 * Creative-Neuro Phase 1 All-in-One Web MVP
 * Multi-Page Tab Bar & Pages Manager Component
 *
 * Features:
 * - Switch between visible pages on active board
 * - Add new page (`+`)
 * - Double-click tab label to rename page inline
 * - Close page tab (`X`) hides it from the tab bar without deleting data or polluting Undo/Redo
 * - Pages manager popover lists all project pages (visible & hidden), allows reopening hidden pages,
 *   and allows deleting pages with an explicit confirmation prompt (preserving the last-page guard)
 */

import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Plus,
  X,
  FileText,
  List,
  FolderOpen,
  Trash2,
  AlertTriangle,
  Pencil,
  Copy,
  ClipboardPaste,
  CopyPlus,
  FolderInput,
  ChevronRight,
  Link2,
} from 'lucide-react';
import { useProjectStore } from '../../store/projectStore.ts';
import type { ProjectSummary } from '../../types/index.ts';
import {
  serializePageForClipboard,
  parsePageClipboardPayload,
} from '../../utils/pageClipboard.ts';
import { useMessages } from '../../i18n/index.ts';
import { shareableLink } from '../../workspace/cloudLinks.ts';
import { notify } from '../../workspace/notify.ts';

let fallbackPageClipboard: string | null = null;

export interface PageTabContextMenuProps {
  pageId: string;
  x: number;
  y: number;
  isSingleTotalPage: boolean;
  otherProjects: ProjectSummary[];
  initialMoveOpen?: boolean;
  onRename: (pageId: string) => void;
  onCopy: (pageId: string) => void;
  /** Present only in a cloud project: only then does a Page have a link to share (#322). */
  onCopyLink?: (pageId: string) => void;
  onPaste: (pageId: string) => void;
  onDuplicate: (pageId: string) => void;
  onMoveToProject: (pageId: string, targetProjectId: string) => void;
  onDelete: (pageId: string) => void;
  onClose: () => void;
  menuRef?: React.RefObject<HTMLDivElement | null>;
}

export const PageTabContextMenu: React.FC<PageTabContextMenuProps> = ({
  pageId,
  x,
  y,
  isSingleTotalPage,
  otherProjects,
  initialMoveOpen = false,
  onRename,
  onCopy,
  onCopyLink,
  onPaste,
  onDuplicate,
  onMoveToProject,
  onDelete,
  onClose,
  menuRef,
}) => {
  const [isMoveOpen, setIsMoveOpen] = useState(initialMoveOpen);
  const m = useMessages();
  const canMoveOrDelete = !isSingleTotalPage;
  const hasOtherProjects = otherProjects.length > 0;

  return (
    <div
      ref={menuRef}
      style={{ left: x, top: y }}
      className="fixed z-[99999] w-48 rounded-xl bg-slate-900/95 border border-slate-700/80 shadow-2xl backdrop-blur-md py-1.5 text-xs text-slate-200 select-none"
      role="menu"
      aria-label={m.pages.contextMenu}
      data-testid="page-tab-context-menu"
      onContextMenu={(e) => e.preventDefault()}
    >
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onRename(pageId);
          onClose();
        }}
        className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-slate-800 text-left transition cursor-pointer"
        data-testid="page-context-rename"
      >
        <Pencil className="w-3.5 h-3.5 text-slate-400" />
        <span>{m.pages.rename}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onCopy(pageId);
          onClose();
        }}
        className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-slate-800 text-left transition cursor-pointer"
        data-testid="page-context-copy"
      >
        <Copy className="w-3.5 h-3.5 text-slate-400" />
        <span>{m.pages.copy}</span>
      </button>

      {onCopyLink && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onCopyLink(pageId);
            onClose();
          }}
          className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-slate-800 text-left transition cursor-pointer"
          data-testid="page-context-copy-link"
        >
          <Link2 className="w-3.5 h-3.5 text-slate-400" />
          <span>{m.links.copyPageLink}</span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onPaste(pageId);
          onClose();
        }}
        className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-slate-800 text-left transition cursor-pointer"
        data-testid="page-context-paste"
      >
        <ClipboardPaste className="w-3.5 h-3.5 text-slate-400" />
        <span>{m.pages.paste}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onDuplicate(pageId);
          onClose();
        }}
        className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-slate-800 text-left transition cursor-pointer"
        data-testid="page-context-duplicate"
      >
        <CopyPlus className="w-3.5 h-3.5 text-slate-400" />
        <span>{m.pages.duplicate}</span>
      </button>

      <div
        className="relative"
        onMouseEnter={() => {
          if (canMoveOrDelete && hasOtherProjects) setIsMoveOpen(true);
        }}
        onMouseLeave={() => setIsMoveOpen(false)}
      >
        <button
          type="button"
          role="menuitem"
          disabled={!canMoveOrDelete || !hasOtherProjects}
          onClick={() => {
            if (canMoveOrDelete && hasOtherProjects) {
              setIsMoveOpen((prev) => !prev);
            }
          }}
          className={`w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left transition ${
            canMoveOrDelete && hasOtherProjects
              ? 'hover:bg-slate-800 cursor-pointer'
              : 'opacity-40 cursor-not-allowed text-slate-500'
          }`}
          data-testid="page-context-move"
        >
          <span className="flex items-center gap-2">
            <FolderInput className="w-3.5 h-3.5 text-slate-400" />
            <span>{m.pages.move}</span>
          </span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
        </button>

        {isMoveOpen && canMoveOrDelete && hasOtherProjects && (
          <div
            className="absolute left-full top-0 ml-1 w-48 rounded-xl bg-slate-900/95 border border-slate-700/80 shadow-2xl backdrop-blur-md py-1.5 z-[100000]"
            role="menu"
            data-testid="page-context-move-submenu"
          >
            <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {m.pages.moveToProject}
            </div>
            {otherProjects.map((proj) => (
              <button
                key={proj.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  onMoveToProject(pageId, proj.id);
                  onClose();
                }}
                className="w-full px-3 py-1.5 text-left truncate hover:bg-indigo-600/30 hover:text-white transition cursor-pointer"
                data-testid={`page-context-move-to-${proj.id}`}
              >
                {proj.name}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="my-1 border-t border-slate-800" />

      <button
        type="button"
        role="menuitem"
        disabled={!canMoveOrDelete}
        onClick={() => {
          if (!canMoveOrDelete) return;
          onDelete(pageId);
          onClose();
        }}
        title={
          isSingleTotalPage
            ? m.pages.cannotDeleteLast
            : m.pages.deletePage
        }
        className={`w-full px-3 py-1.5 flex items-center gap-2 text-left transition ${
          canMoveOrDelete
            ? 'text-rose-400 hover:bg-rose-500/20 cursor-pointer'
            : 'opacity-40 cursor-not-allowed text-slate-500'
        }`}
        data-testid="page-context-delete"
      >
        <Trash2 className="w-3.5 h-3.5" />
        <span>{m.pages.delete}</span>
      </button>
    </div>
  );
};

export interface PageTabsProps {
  className?: string;
}

export const PageTabs: React.FC<PageTabsProps> = ({ className = '' }) => {
  const project = useProjectStore((s) => s.project);
  const projectLocation = useProjectStore((s) => s.projectLocation);
  const pages = useProjectStore((s) => s.pages);
  const activePageId = useProjectStore((s) => s.activePageId);
  const setActivePage = useProjectStore((s) => s.setActivePage);
  const addPage = useProjectStore((s) => s.addPage);
  const m = useMessages();
  const updatePageTitle = useProjectStore((s) => s.updatePageTitle);
  const hidePage = useProjectStore((s) => s.hidePage);
  const reopenPage = useProjectStore((s) => s.reopenPage);
  const deletePage = useProjectStore((s) => s.deletePage);
  const reorderPageTabs = useProjectStore((s) => s.reorderPageTabs);
  const duplicatePage = useProjectStore((s) => s.duplicatePage);
  const pastePagePayload = useProjectStore((s) => s.pastePagePayload);
  const movePageToProject = useProjectStore((s) => s.movePageToProject);
  const availableProjects = useProjectStore((s) => s.availableProjects);
  const refreshAvailableProjects = useProjectStore((s) => s.refreshAvailableProjects);

  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState<string>('');
  const [isManagerOpen, setIsManagerOpen] = useState(false);
  const [pendingDeletePageId, setPendingDeletePageId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    pageId: string;
    x: number;
    y: number;
  } | null>(null);
  const [draggedPageId, setDraggedPageId] = useState<string | null>(null);
  const [dragOverPageId, setDragOverPageId] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const managerRef = useRef<HTMLDivElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const tabListRef = useRef<HTMLDivElement | null>(null);

  const orderedPageIds =
    Array.isArray(project.pageIds) && project.pageIds.length > 0
      ? project.pageIds.filter((id) => Boolean(pages[id]))
      : Object.keys(pages);

  const visiblePageIds = orderedPageIds.filter((id) => !pages[id]?.hidden);
  const hiddenPageIds = orderedPageIds.filter((id) => Boolean(pages[id]?.hidden));
  const hiddenCount = hiddenPageIds.length;
  const isSingleVisiblePage = visiblePageIds.length <= 1;
  const isSingleTotalPage = orderedPageIds.length <= 1;

  useEffect(() => {
    if (editingPageId && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingPageId]);

  useEffect(() => {
    const container = tabListRef.current;
    if (!container) return;
    const activeTab = container.querySelector(
      `[data-testid="page-tab-${activePageId}"]`
    ) as HTMLElement | null;
    activeTab?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activePageId, visiblePageIds.length]);

  useEffect(() => {
    if (!isManagerOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (managerRef.current && !managerRef.current.contains(e.target as HTMLElement)) {
        setIsManagerOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [isManagerOpen]);

  useEffect(() => {
    if (!contextMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        contextMenuRef.current &&
        !contextMenuRef.current.contains(e.target as HTMLElement)
      ) {
        setContextMenu(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [contextMenu]);

  const handleCopyPage = async (pageId: string) => {
    const serialized = await serializePageForClipboard(
      pageId,
      useProjectStore.getState()
    );
    if (!serialized) return;
    fallbackPageClipboard = serialized;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(serialized);
      } catch {
        // Fallback already stored in memory
      }
    }
  };

  const handlePastePage = async (insertAfterPageId: string) => {
    let rawText: string | null = null;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      try {
        rawText = await navigator.clipboard.readText();
      } catch {
        rawText = null;
      }
    }
    const candidate = rawText || fallbackPageClipboard;
    if (!candidate) return;
    const payload = parsePageClipboardPayload(candidate);
    if (!payload) return;
    await pastePagePayload(payload, { insertAfterPageId });
  };

  const otherProjects = availableProjects.filter((p) => p.id !== project.id);

  const startEditing = (pageId: string, currentTitle: string) => {
    setEditingPageId(pageId);
    setDraftTitle(currentTitle);
  };

  const commitRename = () => {
    if (editingPageId) {
      const trimmed = draftTitle.trim();
      if (trimmed.length > 0) {
        updatePageTitle(editingPageId, trimmed);
      }
      setEditingPageId(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      commitRename();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditingPageId(null);
    }
  };

  const handleHidePage = (e: React.MouseEvent, pageId: string) => {
    e.stopPropagation();
    if (isSingleVisiblePage) return;
    hidePage(pageId);
  };

  const handleRequestDelete = (e: React.MouseEvent, pageId: string) => {
    e.stopPropagation();
    if (isSingleTotalPage) return;
    setPendingDeletePageId(pageId);
    setIsManagerOpen(false);
  };

  const handleConfirmDelete = () => {
    if (pendingDeletePageId && !isSingleTotalPage) {
      deletePage(pendingDeletePageId);
    }
    setPendingDeletePageId(null);
  };

  const pendingDeletePage = pendingDeletePageId ? pages[pendingDeletePageId] : null;

  const handleTabListWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const container = tabListRef.current;
    if (!container) return;
    if (container.scrollWidth > container.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      container.scrollLeft += e.deltaY;
    }
  };

  return (
    <div className={`relative flex items-center gap-1 flex-1 min-w-0 justify-center ${className}`}>
      <div
        ref={tabListRef}
        onWheel={handleTabListWheel}
        className="flex items-center gap-1 bg-slate-950/90 p-1 rounded-xl border border-slate-800 overflow-x-auto min-w-0 max-w-full"
        role="tablist"
        aria-label={m.pages.projectPages}
        data-testid="page-tabs-bar"
      >
        {visiblePageIds.map((pageId) => {
          const page = pages[pageId];
          if (!page) return null;

          const isActive = pageId === activePageId;
          const isEditing = pageId === editingPageId;
          const displayTitle = page.title || page.name || m.pages.untitled;

          return (
            <div
              key={pageId}
              role="tab"
              aria-selected={isActive}
              draggable={!isEditing}
              onDragStart={(e) => {
                if (isEditing) {
                  e.preventDefault();
                  return;
                }
                setDraggedPageId(pageId);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', pageId);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (draggedPageId && draggedPageId !== pageId) {
                  setDragOverPageId(pageId);
                }
              }}
              onDragLeave={() => {
                if (dragOverPageId === pageId) {
                  setDragOverPageId(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const sourceId =
                  draggedPageId || e.dataTransfer.getData('text/plain');
                if (sourceId && sourceId !== pageId) {
                  reorderPageTabs(sourceId, pageId);
                }
                setDraggedPageId(null);
                setDragOverPageId(null);
              }}
              onDragEnd={() => {
                setDraggedPageId(null);
                setDragOverPageId(null);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                void refreshAvailableProjects();
                setContextMenu({ pageId, x: e.clientX, y: e.clientY });
              }}
              onClick={() => setActivePage(pageId)}
              onDoubleClick={() => startEditing(pageId, displayTitle)}
              title={m.pages.tabHint}
              className={`group flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-all select-none shrink-0 ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/20'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
              } ${dragOverPageId === pageId ? 'ring-2 ring-indigo-400/80' : ''} ${
                draggedPageId === pageId ? 'opacity-60' : ''
              }`}
              data-testid={`page-tab-${pageId}`}
            >
              <FileText
                className={`w-3.5 h-3.5 shrink-0 ${
                  isActive ? 'text-indigo-200' : 'text-slate-500 group-hover:text-slate-400'
                }`}
              />

              {isEditing ? (
                <input
                  ref={inputRef}
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={handleKeyDown}
                  onClick={(e) => e.stopPropagation()}
                  className="w-28 bg-slate-900 text-white px-1.5 py-0.5 rounded border border-indigo-400 text-xs focus:outline-none"
                  data-testid={`page-tab-rename-input-${pageId}`}
                />
              ) : (
                <span className="truncate max-w-[140px]">{displayTitle}</span>
              )}

              <button
                type="button"
                onClick={(e) => handleHidePage(e, pageId)}
                disabled={isSingleVisiblePage}
                title={
                  isSingleVisiblePage
                    ? m.pages.keepOneVisible
                    : m.pages.closeTab(displayTitle)
                }
                aria-label={m.pages.closeLabel(displayTitle)}
                className={`p-0.5 rounded transition ${
                  isSingleVisiblePage
                    ? 'opacity-30 cursor-not-allowed'
                    : isActive
                      ? 'hover:bg-indigo-500 text-indigo-200 hover:text-white'
                      : 'opacity-0 group-hover:opacity-100 hover:bg-slate-700 text-slate-400 hover:text-slate-200'
                }`}
                data-testid={`close-page-tab-btn-${pageId}`}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => addPage()}
        title={m.pages.addPage}
        aria-label={m.pages.addPage}
        className="flex items-center justify-center w-8 h-8 rounded-xl border border-slate-800 bg-slate-950/90 text-slate-400 hover:text-white hover:bg-slate-800 transition shrink-0 cursor-pointer"
        data-testid="add-page-btn"
      >
        <Plus className="w-4 h-4" />
      </button>

      {/* Pages Manager Button & Popover */}
      <div className="relative shrink-0" ref={managerRef}>
        <button
          type="button"
          onClick={() => setIsManagerOpen((prev) => !prev)}
          title={m.pages.manageTitle}
          aria-label={m.pages.manageLabel}
          aria-expanded={isManagerOpen}
          className={`flex items-center gap-1 px-2 h-8 rounded-xl border text-xs font-medium transition cursor-pointer ${
            isManagerOpen
              ? 'bg-indigo-600/20 border-indigo-500/50 text-indigo-300'
              : 'bg-slate-950/90 border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800/80'
          }`}
          data-testid="pages-manager-btn"
        >
          <List className="w-3.5 h-3.5" />
          {hiddenCount > 0 && (
            <span
              className="px-1.5 py-0.2 text-[10px] rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30"
              data-testid="hidden-pages-count"
            >
              +{hiddenCount}
            </span>
          )}
        </button>

        {isManagerOpen && (
          <div
            className="absolute right-0 top-full mt-2 w-72 rounded-2xl bg-slate-900/95 border border-slate-800 shadow-2xl backdrop-blur-md z-[120] overflow-hidden"
            data-testid="pages-manager-popover"
          >
            <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                {m.pages.hiddenPages(hiddenPageIds.length)}
              </span>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/60">
              {hiddenPageIds.length === 0 ? (
                <div className="px-3.5 py-4 text-center text-xs text-slate-500">
                  {m.pages.noHidden}
                </div>
              ) : (
                hiddenPageIds.map((pageId) => {
                  const page = pages[pageId];
                  if (!page) return null;
                  const displayTitle = page.title || page.name || m.pages.untitled;

                  return (
                    <div
                      key={pageId}
                      onClick={() => {
                        reopenPage(pageId);
                        setIsManagerOpen(false);
                      }}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition hover:bg-slate-800/70 text-slate-300"
                      data-testid={`pages-manager-item-${pageId}`}
                    >
                      <div className="min-w-0 flex-1">
                        <span className="text-xs font-medium truncate block">
                          {displayTitle}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            reopenPage(pageId);
                            setIsManagerOpen(false);
                          }}
                          title={m.pages.open(displayTitle)}
                          aria-label={m.pages.open(displayTitle)}
                          className="p-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 transition cursor-pointer"
                          data-testid={`reopen-page-btn-${pageId}`}
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => handleRequestDelete(e, pageId)}
                          disabled={isSingleTotalPage}
                          title={
                            isSingleTotalPage
                              ? m.pages.cannotDeleteLast
                              : m.pages.deleteNamed(displayTitle)
                          }
                          aria-label={m.pages.deleteNamed(displayTitle)}
                          className={`p-1.5 rounded-lg transition ${
                            isSingleTotalPage
                              ? 'opacity-30 cursor-not-allowed text-slate-500'
                              : 'hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 cursor-pointer'
                          }`}
                          data-testid={`delete-page-btn-${pageId}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Page Tab Context Menu Portal */}
      {contextMenu &&
        pages[contextMenu.pageId] &&
        typeof document !== 'undefined' &&
        createPortal(
          <PageTabContextMenu
            pageId={contextMenu.pageId}
            x={contextMenu.x}
            y={contextMenu.y}
            isSingleTotalPage={isSingleTotalPage}
            otherProjects={otherProjects}
            menuRef={contextMenuRef}
            onRename={(pid) => {
              const p = pages[pid];
              const title = p?.title || p?.name || m.pages.untitled;
              startEditing(pid, title);
            }}
            onCopy={(pid) => {
              void handleCopyPage(pid);
            }}
            onCopyLink={
              projectLocation.kind === 'cloud'
                ? (pid) => {
                    void navigator.clipboard
                      .writeText(shareableLink(new URL(window.location.href), project.id, pid))
                      .then(() => notify(m.links.linkCopied));
                  }
                : undefined
            }
            onPaste={(pid) => {
              void handlePastePage(pid);
            }}
            onDuplicate={(pid) => {
              duplicatePage(pid);
            }}
            onMoveToProject={(pid, targetProjId) => {
              // A tab with the target open reloads it (and sees the page) when next focused.
              void movePageToProject(pid, targetProjId);
            }}
            onDelete={(pid) => {
              if (!isSingleTotalPage) {
                setPendingDeletePageId(pid);
              }
            }}
            onClose={() => setContextMenu(null)}
          />,
          document.body
        )}

      {/* Explicit Delete Page Confirmation Dialog */}
      {pendingDeletePage &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[999999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm select-none"
            onClick={() => setPendingDeletePageId(null)}
          >
            <div
              className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl p-5 space-y-4 text-slate-100"
              onClick={(e) => e.stopPropagation()}
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="delete-page-dialog-title"
              data-testid="confirm-delete-page-dialog"
            >
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="delete-page-dialog-title" className="text-sm font-bold text-white">
                    {m.pages.confirmTitle(pendingDeletePage.title || pendingDeletePage.name || m.pages.untitled)}
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    {m.pages.confirmText(pendingDeletePage.nodeIds?.length ?? 0)}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingDeletePageId(null)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
                  data-testid="cancel-delete-page-btn"
                >
                  {m.pages.cancel}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition cursor-pointer"
                  data-testid="confirm-delete-page-btn"
                >
                  {m.pages.confirmDelete}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default PageTabs;
