/**
 * One project in the Workspace window (#174), the same in Home, 最近開啟 and 草稿.
 *
 * Collapsed: a blue dot for the project open in this tab, name (+ draft countdown) and description on
 * the left, Last Modified / Last Opened on the right. Expanded: name, then description, opened,
 * modified and saved path, one per line. A click selects; a double-click opens (collapsed: anywhere
 * on the row, expanded: on the name line); ⌘/Ctrl + click opens in a new tab. The ⋯ button and a
 * right-click open the row's menu (#175); expanded, the description (and a draft's name) can be edited.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, MoreHorizontal, Pencil, X } from 'lucide-react';
import { formatRowDate, type WorkspaceRow } from '../../workspace/workspaceRows.ts';
import { opensInNewTab } from '../../workspace/workspaceNavigation.ts';
import { useRowSelection } from './WorkspaceSelection.tsx';
import { RowMenu, type RowMenuItem } from './RowMenu.tsx';
import { useMessages } from '../../i18n/index.ts';

export interface ProjectRowProps {
  row: WorkspaceRow;
  isDark: boolean;
  /** `newTab`: ⌘/Ctrl + click. */
  onOpen: (newTab: boolean) => void;
  /** The saved path when the row does not know it yet (read when expanded). */
  resolvePath?: () => Promise<string>;
  /** Shown red next to the name, e.g. a file that is gone. */
  warning?: string;
  /** The row's menu (⋯ button and right-click). */
  menuItems?: RowMenuItem[];
  /** Editing the name; only drafts can be renamed (#173). Resolves to whether it was saved. */
  onSaveName?: (name: string) => Promise<boolean>;
  onSaveDescription?: (description: string) => Promise<boolean>;
  testId: string;
}

export const ProjectRow: React.FC<ProjectRowProps> = ({
  row,
  isDark,
  onOpen,
  resolvePath,
  warning,
  menuItems,
  onSaveName,
  onSaveDescription,
  testId,
}) => {
  const { selected, select } = useRowSelection(row.key, () => onOpen(false));
  const m = useMessages();
  const [expanded, setExpanded] = useState(false);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [resolvedPath, setResolvedPath] = useState('');
  const path = row.path ?? resolvedPath;
  const resolvePathRef = useRef(resolvePath);
  resolvePathRef.current = resolvePath;

  useEffect(() => {
    const resolve = resolvePathRef.current;
    if (!expanded || row.path || !resolve) return;
    let alive = true;
    void resolve().then((resolved) => alive && setResolvedPath(resolved));
    return () => {
      alive = false;
    };
  }, [expanded, row.path]);

  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const surface = selected
    ? isDark
      ? 'bg-indigo-500/20'
      : 'bg-indigo-50'
    : isDark
    ? 'hover:bg-slate-800/50'
    : 'hover:bg-slate-50';

  const onRowClick = (event: React.MouseEvent) => {
    if (opensInNewTab(event)) {
      onOpen(true);
      return;
    }
    select();
  };
  const openOnDoubleClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    onOpen(false);
  };

  const name = (
    <span className="flex items-center gap-2 min-w-0">
      <span className="font-medium text-base truncate" data-testid={`${testId}-name`}>
        {row.name}
      </span>
      <span
        className={`text-xs shrink-0 px-1.5 py-0.5 rounded-md ${isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}
        data-testid={`${testId}-location`}
        data-location={row.location}
      >
        {row.location === 'cloud' ? m.workspace.locationCloud : row.location === 'file' ? m.workspace.locationFile : m.workspace.locationDraft}
      </span>
      {row.daysLeft !== undefined && (
        <span
          className={`text-sm shrink-0 ${row.daysLeft <= 1 ? 'text-rose-400' : muted}`}
          data-testid={`${testId}-countdown`}
        >
          {m.workspace.deletesIn(row.daysLeft)}
        </span>
      )}
      {warning && <span className="text-sm text-rose-400 shrink-0">{warning}</span>}
    </span>
  );

  // Between the toggle and the name; rows without it keep the space so names line up.
  const openDot = (
    <span className="w-2.5 shrink-0 flex justify-center pt-[11px] self-start">
      {row.isOpenHere && (
        <span
          className="w-2.5 h-2.5 rounded-full bg-blue-500"
          title={m.workspace.openHere}
          aria-label={m.workspace.openHere}
          data-testid={`${testId}-open-here`}
        />
      )}
    </span>
  );

  return (
    <li
      className={`flex items-start gap-1.5 px-2 py-2.5 cursor-default select-none ${surface}`}
      data-row-key={row.key}
      data-project-id={row.projectId ?? undefined}
      data-selected={selected ? 'true' : 'false'}
      data-testid={testId}
      aria-selected={selected}
      role="option"
      onClick={onRowClick}
      onDoubleClick={expanded ? undefined : openOnDoubleClick}
      onContextMenu={(event) => {
        if (!menuItems) return;
        event.preventDefault();
        select();
        setMenuAt({ x: event.clientX, y: event.clientY });
      }}
    >
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setExpanded((value) => !value);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        aria-expanded={expanded}
        aria-label={expanded ? m.workspace.collapse : m.workspace.expand}
        className={`p-1 rounded-md shrink-0 cursor-pointer ${isDark ? 'hover:bg-slate-700' : 'hover:bg-slate-200'}`}
        data-testid={`${testId}-toggle`}
      >
        <ChevronRight className={`w-4 h-4 transition-transform ${expanded ? 'rotate-90' : ''}`} />
      </button>
      {openDot}

      {expanded ? (
        <div className="flex-1 min-w-0 space-y-1 py-0.5" data-testid={`${testId}-details`}>
          <EditableLine
            value={row.name}
            onSave={onSaveName}
            isDark={isDark}
            testId={`${testId}-name-line`}
            editLabel={m.workspace.rename}
            onDoubleClick={openOnDoubleClick}
          >
            {name}
          </EditableLine>
          <EditableLine
            value={row.description}
            onSave={onSaveDescription}
            isDark={isDark}
            testId={`${testId}-description-line`}
            editLabel={m.workspace.editDescription}
            label={m.workspace.description}
          >
            <span className="min-w-0" data-testid={`${testId}-description`}>
              {row.description}
            </span>
          </EditableLine>
          <Detail label={m.workspace.lastOpened} value={formatRowDate(row.openedAt)} testId={`${testId}-opened`} />
          <Detail label={m.workspace.lastModified} value={formatRowDate(row.modifiedAt)} testId={`${testId}-modified`} />
          <Detail label={m.workspace.savedTo} value={path} testId={`${testId}-path`} breakAll />
        </div>
      ) : (
        <div className="flex-1 min-w-0 flex items-start justify-between gap-3 py-0.5">
          <div className="min-w-0">
            {name}
            <div className={`text-sm truncate min-h-5 ${muted}`} data-testid={`${testId}-description`}>
              {row.description}
            </div>
          </div>
          <div className="text-right shrink-0 text-sm">
            <div>
              <span className={`${muted} mr-1.5`}>{m.workspace.lastModified}</span>
              <span data-testid={`${testId}-modified`}>{formatRowDate(row.modifiedAt)}</span>
            </div>
            <div className={`min-h-5 ${muted}`}>
              <span className="mr-1.5">{m.workspace.lastOpened}</span>
              <span data-testid={`${testId}-opened`}>{formatRowDate(row.openedAt)}</span>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-1.5 shrink-0 self-center pl-1">
        {menuItems && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              select();
              const rect = event.currentTarget.getBoundingClientRect();
              setMenuAt({ x: rect.right - 192, y: rect.bottom + 4 });
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            aria-label={m.workspace.moreOptionsFor(row.name)}
            aria-haspopup="menu"
            title={m.workspace.moreOptions}
            className={`p-1.5 rounded-lg cursor-pointer ${isDark ? 'hover:bg-slate-700 text-slate-300' : 'hover:bg-slate-200 text-slate-600'}`}
            data-testid={`${testId}-options`}
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        )}
      </div>
      {menuItems && menuAt && (
        <RowMenu items={menuItems} position={menuAt} isDark={isDark} onClose={() => setMenuAt(null)} testId={`${testId}-menu`} />
      )}
    </li>
  );
};

/**
 * A line of the expanded row with an edit icon at its far right (when it can be edited): the
 * icon turns the line into a text field; Enter or ✓ saves, Escape or × cancels.
 */
const EditableLine: React.FC<{
  value: string;
  onSave?: (value: string) => Promise<boolean>;
  isDark: boolean;
  testId: string;
  editLabel: string;
  label?: string;
  onDoubleClick?: (event: React.MouseEvent) => void;
  children: React.ReactNode;
}> = ({ value, onSave, isDark, testId, editLabel, label, onDoubleClick, children }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const m = useMessages();
  const iconButton = `p-1 rounded-md cursor-pointer shrink-0 ${isDark ? 'hover:bg-slate-700 text-slate-400' : 'hover:bg-slate-200 text-slate-500'}`;
  const stop = (event: React.SyntheticEvent) => event.stopPropagation();

  const commit = async () => {
    if (draft === null || !onSave) return;
    const next = draft.trim();
    if (next === value || (label === undefined && !next)) {
      setDraft(null);
      return;
    }
    if (await onSave(next)) setDraft(null);
  };

  return (
    <div className="text-base flex items-center gap-2 min-h-7" data-testid={testId}>
      {label && <span className="text-slate-400 shrink-0 w-28">{label}</span>}
      {draft === null ? (
        <>
          <div className={`flex-1 min-w-0 flex items-center ${onDoubleClick ? 'cursor-pointer' : ''}`} onDoubleClick={onDoubleClick}>
            {children}
          </div>
          {onSave && (
            <button
              type="button"
              onClick={(event) => {
                stop(event);
                setDraft(value);
              }}
              onDoubleClick={stop}
              aria-label={editLabel}
              title={editLabel}
              className={iconButton}
              data-testid={`${testId}-edit`}
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
        </>
      ) : (
        <>
          <input
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onClick={stop}
            onDoubleClick={stop}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Enter') void commit();
              if (event.key === 'Escape') setDraft(null);
            }}
            placeholder={label ? m.workspace.noDescription : ''}
            className={`flex-1 min-w-0 px-2 py-1 rounded-md border text-base focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
              isDark ? 'bg-slate-950 border-slate-700' : 'bg-white border-slate-300'
            }`}
            data-testid={`${testId}-input`}
          />
          <button type="button" onClick={(event) => (stop(event), void commit())} aria-label={m.workspace.save} className={iconButton} data-testid={`${testId}-save`}>
            <Check className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={(event) => (stop(event), setDraft(null))} aria-label={m.workspace.cancel} className={iconButton}>
            <X className="w-3.5 h-3.5" />
          </button>
        </>
      )}
    </div>
  );
};

const Detail: React.FC<{ label: string; value: string; testId: string; breakAll?: boolean }> = ({
  label,
  value,
  testId,
  breakAll,
}) => (
  <div className="text-base flex gap-2">
    <span className="text-slate-400 shrink-0 w-28">{label}</span>
    <span className={breakAll ? 'break-all' : 'min-w-0'} data-testid={testId}>
      {value}
    </span>
  </div>
);
