import { memo, useLayoutEffect, useRef, type PointerEvent } from 'react';
import { formatDuration } from '../formatDuration.ts';
import { startOf, totalOf } from './clips.ts';
import type { Editor } from './useEditor.ts';
import type { FilmStrip } from './useFilm.ts';

/** Height of the ruler, where a press always moves the white line. */
const ruler = 32;
/** How near an edge the mouse takes hold of it, in pixels. */
const reach = 14;
const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];
const mostPictures = 160;

const percentOf = (length: number) => (seconds: number) => `${(seconds / length) * 100}%`;

const Ruler = memo(function Ruler({ length, zoom }: { length: number; zoom: number }) {
  const percent = percentOf(length);
  const every = steps.find((step) => step >= length / (10 * zoom)) ?? steps.at(-1)!;
  return (
    <div aria-hidden="true" className="absolute inset-x-0 top-0 h-8 overflow-hidden text-xs leading-[18px] text-muted tabular-nums">
      {Array.from({ length: Math.ceil(length / every) }, (_, n) => (
        <span key={n} className="absolute top-0.5 h-6 border-l border-line pl-[5px]" style={{ left: percent(n * every) }}>
          {formatDuration(n * every)}
        </span>
      ))}
    </div>
  );
});

/** The pictures of one clip, each where it falls in the clip. */
const Strip = memo(function Strip({ film, start, end, count }: { film: FilmStrip; start: number; end: number; count: number }) {
  const length = film.secondsPerPicture * film.pictures.length;
  const percent = percentOf(end - start);
  const each = length / count;
  const first = Math.floor(start / each);
  const cells = Array.from({ length: Math.max(0, Math.ceil(end / each) - first) }, (_, n) => first + n);
  return cells.map((n) => {
    const picture = film.pictures[Math.min(film.pictures.length - 1, Math.floor(((n + 0.5) * each) / film.secondsPerPicture))];
    if (!picture) return null;
    const { url, columns, rows, column, row } = picture;
    const along = (at: number, of: number) => (of > 1 ? `${(at / (of - 1)) * 100}%` : '0%');
    return (
      <div key={n} className="absolute inset-y-0 overflow-hidden border-r border-ground" style={{ left: percent(n * each - start), width: percent(each) }}>
        <div
          className="absolute left-1/2 h-full min-w-full -translate-x-1/2"
          style={{
            aspectRatio: film.ratio,
            backgroundImage: `url("${url}")`,
            backgroundSize: `${columns * 100}% ${rows * 100}%`,
            backgroundPosition: `${along(column, columns)} ${along(row, rows)}`,
          }}
        />
      </div>
    );
  });
});

interface Props {
  editor: Editor;
  /** Length of the video in seconds. */
  length: number;
  film: FilmStrip | null;
}

/** The kept parts one after another, on a scale as long as the video. */
export function Timeline({ editor, length, film }: Props) {
  const { x, clips, drag, hover, zoom, selected } = editor;
  const box = useRef<HTMLDivElement>(null);
  const zoomBefore = useRef(zoom);
  const percent = percentOf(length);
  const total = totalOf(clips);
  const lifted = drag?.kind === 'clip' && drag.moved ? drag : null;

  // Keeps the white line in sight, and in the middle while zooming.
  useLayoutEffect(() => {
    const view = box.current;
    if (!view || drag) return;
    const at = (x / length) * view.clientWidth * zoom;
    const zoomed = zoomBefore.current !== zoom;
    zoomBefore.current = zoom;
    if (zoomed || at < view.scrollLeft + 20 || at > view.scrollLeft + view.clientWidth - 20) view.scrollLeft = at - view.clientWidth / 2;
  }, [x, zoom, length, drag]);

  function pointer({ clientX, clientY, currentTarget }: PointerEvent) {
    const { left, top, width } = currentTarget.getBoundingClientRect();
    return { at: ((clientX - left) / width) * length, perPixel: length / width, onRuler: clientY - top < ruler };
  }

  function press(event: PointerEvent) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const { at, perPixel, onRuler } = pointer(event);
    editor.press(at, reach * perPixel, !onRuler);
  }

  function move(event: PointerEvent) {
    const { at, perPixel } = pointer(event);
    if (drag) editor.pull(at, 5 * perPixel);
    else if (event.pointerType === 'mouse') editor.pass(at);
  }

  return (
    <div ref={box} data-testid="timeline-view" className="-my-2 overflow-x-auto py-2">
      <div style={{ width: `${zoom * 100}%` }}>
        <div
          role="slider"
          tabIndex={0}
          aria-label="時間軸"
          aria-valuemin={0}
          aria-valuemax={Math.round(total)}
          aria-valuenow={Math.round(x)}
          aria-valuetext={formatDuration(Math.floor(x))}
          onPointerDown={press}
          onPointerMove={move}
          onPointerUp={editor.release}
          onPointerCancel={editor.release}
          onPointerLeave={() => editor.pass(null)}
          className="relative h-26 cursor-pointer touch-none select-none"
        >
          <Ruler length={length} zoom={zoom} />
          <div className="absolute inset-x-0 top-8 bottom-0 rounded-[10px] bg-surface" />
          <ul aria-label="保留的片段">
            {clips.map(({ start, end }, index) => {
              const held = lifted?.to === index;
              return (
                <li
                  key={index}
                  aria-current={index === selected}
                  aria-label={`第 ${index + 1} 段：${formatDuration(start)} 到 ${formatDuration(end)}`}
                  className={`absolute top-8 bottom-0 overflow-hidden rounded-[9px] bg-line ${held ? 'z-1 shadow-xl shadow-black/60' : ''}`}
                  style={{ left: percent(held ? lifted.left : startOf(index, clips)), width: `calc(${percent(end - start)} - 2px)` }}
                >
                  {film && <Strip film={film} start={start} end={end} count={Math.min(mostPictures, Math.round(12 * zoom))} />}
                  <div className={`absolute inset-0 rounded-[9px] border-x-14 border-y-4 ${index === selected ? 'border-accent' : 'border-idle'}`} />
                  {(['left', 'right'] as const).map((side) => (
                    // As wide as where a press takes hold of the edge.
                    <span
                      key={side}
                      data-testid={`${side}-edge`}
                      style={{ [side]: 0, width: `min(${reach}px, 33%)` }}
                      className="absolute inset-y-0 flex cursor-ew-resize items-center justify-center"
                    >
                      <span className="h-6 w-[3px] max-w-1/3 rounded-full bg-ground" />
                    </span>
                  ))}
                </li>
              );
            })}
          </ul>
          {hover !== null && (
            <div data-testid="hover-line" className="pointer-events-none absolute top-5.5 bottom-0 z-2 border-l-2 border-dashed border-white" style={{ left: percent(hover) }}>
              <span className="absolute -top-5.5 left-1.5 rounded-[5px] bg-ground px-1.5 text-xs leading-5 tabular-nums">{formatDuration(Math.floor(hover))}</span>
            </div>
          )}
          <div
            data-testid="playhead"
            className="pointer-events-none absolute top-3 -bottom-1.5 z-2 w-[3px] -translate-x-1/2 rounded-sm bg-white shadow-[0_0_0_1px_var(--color-ground)]"
            style={{ left: percent(x) }}
          >
            <div className="absolute -top-1 -left-1.5 h-4.5 w-[15px] rounded-t-sm rounded-b-lg bg-white" />
          </div>
        </div>
      </div>
    </div>
  );
}
