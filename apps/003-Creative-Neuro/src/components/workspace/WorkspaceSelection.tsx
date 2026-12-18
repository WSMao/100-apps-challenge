/**
 * Selection across all rows of the Workspace window (#174): one selected row at a time in Home,
 * 最近開啟 and 草稿 together; ↑/↓ move it in window order, Enter opens it in this tab. Also the
 * signal for every zone to re-read its rows after a row action (#175).
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { moveSelection } from '../../workspace/workspaceRows.ts';

interface WorkspaceSelection {
  selectedKey: string | null;
  select(key: string): void;
  /** How Enter opens the row; returns the unregister function. */
  registerOpen(key: string, open: () => void): () => void;
  /** Bumped when a row action may have changed any zone. */
  version: number;
  refreshAll(): void;
}

const SelectionContext = createContext<WorkspaceSelection | null>(null);

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

export const WorkspaceSelectionProvider: React.FC<{
  containerRef: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}> = ({ containerRef, children }) => {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const refreshAll = useCallback(() => setVersion((v) => v + 1), []);
  const opens = useRef(new Map<string, () => void>());
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedKey;

  const registerOpen = useCallback((key: string, open: () => void) => {
    opens.current.set(key, open);
    return () => {
      if (opens.current.get(key) === open) opens.current.delete(key);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const container = containerRef.current;
      if (!container || isTyping(event.target)) return;
      // Only while the Workspace window itself has the keyboard (not another dialog on top of it).
      const target = event.target as Node | null;
      if (target !== document.body && !(target && container.contains(target))) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const keys = [...container.querySelectorAll<HTMLElement>('[data-row-key]')].map((el) => el.dataset.rowKey!);
        const next = moveSelection(keys, selectedRef.current, event.key === 'ArrowDown' ? 1 : -1);
        if (!next) return;
        event.preventDefault();
        event.stopPropagation();
        setSelectedKey(next);
        container.querySelector(`[data-row-key="${CSS.escape(next)}"]`)?.scrollIntoView?.({ block: 'nearest' });
        return;
      }
      if (event.key === 'Enter' && selectedRef.current) {
        const open = opens.current.get(selectedRef.current);
        if (!open) return;
        event.preventDefault();
        event.stopPropagation();
        open();
      }
    };
    // Capture: the canvas shortcuts (arrow keys nudge objects) must not see these keys meanwhile.
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [containerRef]);

  const value = useMemo(
    () => ({ selectedKey, select: setSelectedKey, registerOpen, version, refreshAll }),
    [selectedKey, registerOpen, version, refreshAll]
  );
  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
};

/** Selection state for one row; works (unselectable) outside a provider. */
export function useRowSelection(key: string, open: () => void) {
  const context = useContext(SelectionContext);
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => context?.registerOpen(key, () => openRef.current()), [context, key]);
  return {
    selected: context?.selectedKey === key,
    select: () => context?.select(key),
  };
}

/** Every zone re-reads its rows when `version` changes; `refreshAll` after a row action. */
export function useWorkspaceRefresh(): { version: number; refreshAll: () => void } {
  const context = useContext(SelectionContext);
  return { version: context?.version ?? 0, refreshAll: context?.refreshAll ?? (() => {}) };
}
