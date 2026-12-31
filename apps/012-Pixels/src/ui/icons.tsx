// Line icons on a 24 × 24 grid, stroked in the text colour.

const PATHS = {
  select: 'M5 3l14 8-6 1.5L10 19z',
  arrow: 'M5 19L19 5M10 5h9v9',
  line: 'M5 19L19 5',
  rectangle: 'M4 6h16v12H4z',
  pen: 'M4 20l4-1 11-11-3-3L5 16zM14 7l3 3',
  highlighter: 'M9 15l-3 3v2h5l2-2M9 15l7-11 4 4-11 7zM9 15l4 3',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  marker: 'M12 21a9 9 0 100-18 9 9 0 000 18zM11 9l2-1v8',
  mosaic: 'M4 4h5v5H4zM15 4h5v5h-5zM9.5 9.5h5v5h-5zM4 15h5v5H4zM15 15h5v5h-5z',
  blur: 'M12 3c3.5 4.2 6 7.4 6 10.5a6 6 0 01-12 0C6 10.4 8.5 7.2 12 3z',
  crop: 'M6 2v16h16M2 6h16v16',
  delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  save: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  saveAs: 'M4 7V5h6l2 2h8v12H4zM12 10v6M9 13h6',
  share: 'M12 15V3M8 7l4-4 4 4M6 11H5v10h14V11h-1',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  chevron: 'M6 9l6 6 6-6',
  palette: 'M12 3a9 9 0 000 18c1.5 0 2-1 2-2 0-1.5-1-2 0-3 .6-.6 1.4-1 2.5-1H18a3 3 0 003-3c0-5-4-9-9-9zM7.5 11.5h.01M10 7.5h.01M14.5 7.5h.01',
  capture: 'M4 8h3l1.5-2h7L17 8h3v11H4zM12 16.5a3 3 0 100-6 3 3 0 000 6z',
  picker: 'M14 4l6 6M17 7l-9 9-4 1 1-4 9-9M12 6l6 6',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6',
  'align.left': 'M4 3v18M8 6h12v4H8zM8 14h7v4H8z',
  'align.centre': 'M12 3v18M6 6h12v4H6zM8.5 14h7v4h-7z',
  'align.right': 'M20 3v18M4 6h12v4H4zM9 14h7v4H9z',
  'align.top': 'M3 4h18M6 8h4v12H6zM14 8h4v7h-4z',
  'align.middle': 'M3 12h18M6 6h4v12H6zM14 8.5h4v7h-4z',
  'align.bottom': 'M3 20h18M6 4h4v12H6zM14 9h4v7h-4z',
  'align.spaceAcross': 'M3 4v16M21 4v16M9 7h6v10H9z',
  'align.spaceDown': 'M4 3h16M4 21h16M7 9h10v6H7z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
