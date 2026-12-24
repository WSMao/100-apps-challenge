import { useId, useState } from 'react';

/** A question mark with a note, shown while it is pointed at or has the focus. */
export function HelpNote({ about, children }: { about: string; children: string }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        aria-label={`${about}說明`}
        aria-describedby={id}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        // Safari's engine, which the Mac app uses, does not focus a button that is clicked.
        onClick={(event) => event.currentTarget.focus()}
        className="size-5 shrink-0 rounded-full border border-slate-500 text-xs leading-none text-slate-300 hover:border-sky-400 hover:text-sky-400"
      >
        ?
      </button>
      <p id={id} role="tooltip" hidden={!hovered && !focused} className="text-slate-400">
        {children}
      </p>
    </>
  );
}
