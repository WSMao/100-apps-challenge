/**
 * One project in the Workspace window (#174), the same in Home, 最近開啟 and 草稿.
 *
 * Collapsed: a blue dot for the project open in this tab, name (+ draft countdown) and description on
 * the left, Last Modified / Last Opened on the right. Expanded: name, then description, opened,
 * modified and saved path, one per line. A click selects; a double-click opens (collapsed: anywhere
 * on the row, expanded: on the name line); ⌘/Ctrl + click opens in a new tab.
 */

import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { formatRowDate, type WorkspaceRow } from '../../workspace/workspaceRows.ts';
import { opensInNewTab } from '../../workspace/workspaceNavigation.ts';
import { useRowSelection } from './WorkspaceSelection.tsx';

export interface ProjectRowProps {
  row: WorkspaceRow;
  isDark: boolean;
  /** `newTab`: ⌘/Ctrl + click. */
  onOpen: (newTab: boolean) => void;
  /** The saved path when the row does not know it yet (read when expanded). */
  resolvePath?: () => Promise<string>;
  /** Shown red next to the name, e.g. a file that is gone. */
  warning?: string;
  /** Controls at the far right of the row. */
  actions?: React.ReactNode;
  testId: string;
}

const countdownLabel = (daysLeft: number) => (daysLeft <= 1 ? '明天前刪除' : `${daysLeft} 天後刪除`);

export const ProjectRow: React.FC<ProjectRowProps> = ({ row, isDark, onOpen, resolvePath, warning, actions, testId }) => {
  const { selected, select } = useRowSelection(row.key, () => onOpen(false));
  const [expanded, setExpanded] = useState(false);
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
      {row.daysLeft !== undefined && (
        <span
          className={`text-sm shrink-0 ${row.daysLeft <= 1 ? 'text-rose-400' : muted}`}
          data-testid={`${testId}-countdown`}
        >
          {countdownLabel(row.daysLeft)}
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
          title="在這個分頁開啟中"
          aria-label="在這個分頁開啟中"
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
    >
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setExpanded((value) => !value);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        aria-expanded={expanded}
        aria-label={expanded ? '收合' : '展開'}
        className={`p-1 rounded-md shrink-0 cursor-pointer ${isDark ? 'hover:bg-slate-700' : 'hover:bg-slate-200'}`}
        data-testid={`${testId}-toggle`}
      >
        <ChevronRight className={`w-4 h-4 transition-transform ${expanded ? 'rotate-90' : ''}`} />
      </button>
      {openDot}

      {expanded ? (
        <div className="flex-1 min-w-0 space-y-1 py-0.5" data-testid={`${testId}-details`}>
          <div className="flex items-center gap-2 cursor-pointer" onDoubleClick={openOnDoubleClick} data-testid={`${testId}-name-line`}>
            {name}
          </div>
          <Detail label="Description" value={row.description} testId={`${testId}-description`} />
          <Detail label="Last Opened" value={formatRowDate(row.openedAt)} testId={`${testId}-opened`} />
          <Detail label="Last Modified" value={formatRowDate(row.modifiedAt)} testId={`${testId}-modified`} />
          <Detail label="Saved To" value={path} testId={`${testId}-path`} breakAll />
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
              <span className={`${muted} mr-1.5`}>Last Modified</span>
              <span data-testid={`${testId}-modified`}>{formatRowDate(row.modifiedAt)}</span>
            </div>
            <div className={`min-h-5 ${muted}`}>
              <span className="mr-1.5">Last Opened</span>
              <span data-testid={`${testId}-opened`}>{formatRowDate(row.openedAt)}</span>
            </div>
          </div>
        </div>
      )}

      {actions && <div className="flex items-center gap-1.5 shrink-0 self-center pl-1">{actions}</div>}
    </li>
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
