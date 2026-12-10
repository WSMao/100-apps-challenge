/**
 * The options menu of a Workspace row (#175): opened from the ⋯ button at the row's far right or by
 * right-clicking the row; the same items either way.
 */

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export interface RowMenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  testId: string;
}

export const RowMenu: React.FC<{
  items: RowMenuItem[];
  position: { x: number; y: number };
  isDark: boolean;
  onClose: () => void;
  testId: string;
}> = ({ items, position, isDark, onClose, testId }) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('mousedown', onPointerDown, { capture: true });
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => {
      window.removeEventListener('mousedown', onPointerDown, { capture: true });
      window.removeEventListener('keydown', onKeyDown, { capture: true });
    };
  }, [onClose]);

  // Keep the menu on screen near the window's right and bottom edges.
  const left = Math.min(position.x, window.innerWidth - 200);
  const top = Math.min(position.y, window.innerHeight - (items.length * 36 + 16));

  return createPortal(
    <div
      ref={ref}
      role="menu"
      className={`fixed z-[1000000] w-48 py-1.5 rounded-xl shadow-2xl border text-sm select-none ${
        isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-800'
      }`}
      style={{ left, top }}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
      data-testid={testId}
    >
      {items.map((item) => (
        <button
          key={item.testId}
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            item.onSelect();
          }}
          className={`w-full text-left px-3.5 py-2 cursor-pointer ${
            item.danger ? 'text-rose-400 hover:bg-rose-500/15' : isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
          }`}
          data-testid={item.testId}
        >
          {item.label}
        </button>
      ))}
    </div>,
    document.body
  );
};
