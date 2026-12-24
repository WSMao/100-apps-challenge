import type { ReactNode } from 'react';

const icon = (path: ReactNode, size = 20) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className="shrink-0"
  >
    {path}
  </svg>
);

/** Every one comes with words, or on a button that has a name. */
export const icons = {
  download: icon(<path d="M12 4v11M7 11l5 5 5-5M5 20h14" />),
  settings: icon(
    <>
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="8" cy="17" r="2" />
    </>,
  ),
  link: icon(<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1" />),
  folder: icon(<path d="M3 7h6l2 2h10v10H3z" />),
  play: icon(<path d="M8 5l11 7-11 7z" fill="currentColor" />, 28),
  pause: icon(<path d="M8 5v14M16 5v14" strokeWidth="4" />, 28),
  undo: icon(<path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />),
  redo: icon(<path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />),
  help: icon(<path d="M8.5 9a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.1-1.5 2.3M12 18.5v.01" />),
};
