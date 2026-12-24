import { useEffect, useRef, useState, type ReactNode } from 'react';

interface Props {
  label: string;
  /** Shown on the button in place of the label. */
  icon?: ReactNode;
  /** What the icon tells at a glance, in words. */
  status?: string | null;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}

/** A button in the header that drops a panel down over the page. Its content exists only while open. */
export function HeaderMenu({ label, icon, status, onOpenChange, children }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => onOpenChange?.(open), [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = ({ target }: PointerEvent) => {
      if (!root.current?.contains(target as Node)) setOpen(false);
    };
    const onKeyDown = ({ key }: KeyboardEvent) => key === 'Escape' && setOpen(false);
    // Moving on by keyboard closes it too.
    const onFocusIn = ({ target }: FocusEvent) => {
      if (!root.current?.contains(target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [open]);

  return (
    // On a narrow window the header wraps; the last button still ends at the right edge.
    <div ref={root} className="max-sm:last:ml-auto">
      <button
        type="button"
        aria-expanded={open}
        aria-label={status ? `${label}：${status}` : label}
        title={icon ? label : undefined}
        onClick={() => setOpen(!open)}
        className={icon ? 'block rounded-full p-1 hover:bg-slate-800' : 'rounded-lg border border-slate-600 px-3 py-1'}
      >
        {icon ?? (
          <>
            {label} <span aria-hidden="true">{open ? '▴' : '▾'}</span>
          </>
        )}
      </button>
      {open && (
        // Placed against the header, so it is as wide as the page's content whichever button opened it.
        <section
          aria-label={label}
          className="absolute inset-x-0 top-full z-10 mt-2 max-h-[70vh] space-y-2 overflow-y-auto rounded-lg border border-slate-600 bg-slate-900 p-3 shadow-xl shadow-black/50"
        >
          {children}
        </section>
      )}
    </div>
  );
}
