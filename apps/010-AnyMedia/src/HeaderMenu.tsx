import { useEffect, useRef, useState, type ReactNode } from 'react';

interface Props {
  label: string;
  /** Shown on the button before the label. */
  icon?: ReactNode;
  /** Shown after it. */
  badge?: ReactNode;
  /** Where the panel goes, unless it is a menu of the header. */
  place?: string;
  /** What the icon tells at a glance, in words. */
  status?: string | null;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}

/** A button in the header that drops a panel down over the page. Its content exists only while open. */
export function HeaderMenu({ label, icon, badge, place, status, onOpenChange, children }: Props) {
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
    <div ref={root}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={status ? `${label}：${status}` : label}
        onClick={() => setOpen(!open)}
        className={`flex min-h-11 items-center gap-2 ${icon ? 'rounded-[10px] px-3 hover:bg-surface' : 'text-accent underline underline-offset-4 hover:text-ink'}`}
      >
        {icon}
        {label}
        {badge}
      </button>
      {open && (
        // Placed against the header, so it ends at the same edge whichever button opened it.
        <section
          aria-label={label}
          className={`absolute z-20 max-h-[75vh] space-y-2 overflow-y-auto rounded-[14px] border border-line bg-surface p-4.5 text-sm text-ink shadow-xl shadow-black/50 ${place ?? 'top-full right-7 w-[min(36rem,calc(100%-3.5rem))]'}`}
        >
          {children}
        </section>
      )}
    </div>
  );
}
