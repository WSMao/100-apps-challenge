import { useState, type ReactNode } from 'react';

const rememberedAs = 'anymedia.clipSectionOpen';

/** The clip controls, folded away until wanted. `summary` says what is set while they are out of sight. */
export function ClipSection({ summary, children }: { summary: string | null; children: ReactNode }) {
  const [open, setOpen] = useState(() => localStorage.getItem(rememberedAs) === 'true');

  function toggle() {
    localStorage.setItem(rememberedAs, String(!open));
    setOpen(!open);
  }

  return (
    <section className="rounded-lg border border-slate-700">
      <button type="button" aria-expanded={open} onClick={toggle} className="flex w-full items-center gap-2 px-3 py-2 text-left">
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        剪輯片段
        {!open && summary && <span className="ml-auto text-sm text-sky-400">{summary}</span>}
      </button>
      {open && <div className="space-y-3 px-3 pb-3">{children}</div>}
    </section>
  );
}
