import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useT } from '../i18n';
import type { PixelImage, PixelsApi, Tool } from '../ipc/pixels';
import { clampToImage, type Point, type Size } from '../overlay/selection';
import { Magnifier } from '../ui/Magnifier';
import { paint } from '../ui/paint';
import { colorFormats, pixelColor } from './color';
import { angleBetween, labelPosition, measureSpan, snapAngle } from './geometry';

interface Opened {
  tool: Tool;
  frame: PixelImage;
}

/** The design tools, drawn over a frozen frame on the overlay window. */
export function DesignTools({ api }: { api: PixelsApi }) {
  const [opened, setOpened] = useState<Opened | null>(null);
  /** The color the picker is holding; closing it then keeps the color. */
  const held = useRef<string | null>(null);
  useEffect(() => {
    held.current = null;
  }, [opened]);

  useEffect(() => {
    const opening = api.onToolOpened(async (tool) => {
      const frame = await api.frozenFrame();
      setOpened(frame && { tool, frame });
    });
    // A capture takes the overlay over, e.g. after the window was closed without Escape.
    const capturing = api.onCaptureFrozen(() => setOpened(null));
    const capturingScreen = api.onScreenFrozen(() => setOpened(null));
    return () => {
      void capturingScreen.then((stop) => stop());
      void opening.then((stop) => stop());
      void capturing.then((stop) => stop());
    };
  }, [api]);

  useEffect(() => {
    if (!opened) return;
    // Captured first and stopped, so the capture overlay underneath does not also act.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      setOpened(null);
      void (held.current ? api.pickColor(held.current) : api.cancelCapture());
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [api, opened]);

  if (!opened) return null;
  const picker: PickerActions = {
    onHold: (color) => {
      held.current = color;
    },
    onDone: (color) => {
      setOpened(null);
      void api.pickColor(color);
    },
  };
  return <Surface api={api} picker={picker} {...opened} />;
}

interface PickerActions {
  onHold(color: string): void;
  onDone(color: string): void;
}

type SurfaceProps = Opened & { api: PixelsApi; picker: PickerActions };

function Surface({ api, tool, frame, picker }: SurfaceProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewport = useViewport();

  useEffect(() => {
    if (!canvas.current) return;
    paint(canvas.current, frame);
    void api.revealOverlay();
  }, [api, frame]);

  return (
    <div className="tools" onContextMenu={(event) => event.preventDefault()}>
      <canvas ref={canvas} />
      {tool === 'ruler' && <Ruler viewport={viewport} image={frame} />}
      {tool === 'protractor' && <Protractor viewport={viewport} />}
      {tool === 'crosshair' && <Crosshair viewport={viewport} image={frame} />}
      {tool === 'picker' && <Picker api={api} viewport={viewport} image={frame} {...picker} />}
    </div>
  );
}

function useViewport(): Size {
  const read = () => ({ width: window.innerWidth, height: window.innerHeight });
  const [viewport, setViewport] = useState(read);
  useEffect(() => {
    const onResize = () => setViewport(read());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return viewport;
}

const at = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });

/**
 * Points that can be dragged one at a time, or all together. `constrain` adjusts a
 * single dragged point, e.g. to snap it.
 */
function useDraggable(
  initial: () => Point[],
  constrain?: (moved: Point, index: number, points: Point[]) => Point,
) {
  const [points, setPoints] = useState(initial);
  const drag = useRef<{ index: number | null; from: Point; points: Point[] } | null>(null);

  return {
    points,
    /** Starts dragging one point, or every point when `index` is null. */
    grab: (index: number | null) => (event: PointerEvent) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      drag.current = { index, from: at(event), points };
    },
    surface: {
      onPointerMove: (event: PointerEvent) => {
        const start = drag.current;
        if (!start) return;
        const to = at(event);
        const shift = (p: Point) => ({ x: p.x + to.x - start.from.x, y: p.y + to.y - start.from.y });
        setPoints(
          start.points.map((point, i) => {
            if (start.index === null) return shift(point);
            if (start.index !== i) return point;
            const moved = shift(point);
            return event.shiftKey && constrain ? constrain(moved, i, start.points) : moved;
          }),
        );
      },
      onPointerUp: () => {
        drag.current = null;
      },
    },
  };
}

interface Measure {
  viewport: Size;
  image: Size;
}

function Ruler({ viewport, image }: Measure) {
  const t = useT();
  const { points, grab, surface } = useDraggable(
    () => [
      { x: viewport.width * 0.3, y: viewport.height / 2 },
      { x: viewport.width * 0.7, y: viewport.height / 2 },
    ],
    (moved, index, ends) => snapAngle(ends[1 - index], moved),
  );
  const [from, to] = points;
  const span = measureSpan(from, to, viewport, image);
  const degrees = (Math.atan2(span.height, span.width) * 180) / Math.PI;
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  // One tick every 10 image pixels.
  const tick = (10 * viewport.width) / image.width;

  return (
    <div className="tool" aria-label={t('design.tools')} {...surface}>
      <svg>
        <line className="ruler-body" aria-label={t('action.ruler')} x1={from.x} y1={from.y} x2={to.x} y2={to.y} onPointerDown={grab(null)} />
        <line className="ruler-ticks" strokeDasharray={`1 ${Math.max(tick - 1, 1)}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
        {points.map((point, i) => (
          <circle key={i} className="handle" aria-label={t(i === 0 ? 'ruler.start' : 'ruler.end')} cx={point.x} cy={point.y} r={8} onPointerDown={grab(i)} />
        ))}
      </svg>
      <output className="reading" style={labelPosition(middle, viewport)}>
        {t('ruler.reading', {
          length: Math.round(span.length),
          width: Math.round(span.width),
          height: Math.round(span.height),
          degrees: degrees.toFixed(1),
        })}
      </output>
    </div>
  );
}

// The frame is scaled evenly, so angles are the same in viewport and image pixels.
function Protractor({ viewport }: { viewport: Size }) {
  const t = useT();
  const { points, grab, surface } = useDraggable(() => {
    const centre = { x: viewport.width / 2, y: viewport.height / 2 };
    const reach = Math.min(viewport.width, viewport.height) / 4;
    return [centre, { x: centre.x + reach, y: centre.y }, { x: centre.x, y: centre.y - reach }];
  });
  const [vertex, first, second] = points;
  const names = [t('protractor.vertex'), t('protractor.first'), t('protractor.second')];

  return (
    <div className="tool" aria-label={t('design.tools')} {...surface}>
      <svg>
        <polyline className="arms" points={[first, vertex, second].map((p) => `${p.x},${p.y}`).join(' ')} />
        {points.map((point, i) => (
          <circle key={names[i]} className="handle" aria-label={names[i]} cx={point.x} cy={point.y} r={8} onPointerDown={grab(i)} />
        ))}
      </svg>
      <output className="reading" style={labelPosition(vertex, viewport)}>
        {`${angleBetween(vertex, first, second).toFixed(1)}°`}
      </output>
    </div>
  );
}

function Crosshair({ viewport, image }: Measure) {
  const t = useT();
  const [cursor, setCursor] = useState<Point | null>(null);

  return (
    <div className="tool crosshair" aria-label={t('design.tools')} onPointerMove={(event) => setCursor(at(event))}>
      {cursor && (
        <>
          <div className="hair vertical" aria-label={t('crosshair.vertical')} style={{ left: cursor.x }} />
          <div className="hair horizontal" aria-label={t('crosshair.horizontal')} style={{ top: cursor.y }} />
          <output className="reading" style={labelPosition(cursor, viewport)}>
            {`${Math.floor((cursor.x * image.width) / viewport.width)}, ${Math.floor((cursor.y * image.height) / viewport.height)}`}
          </output>
        </>
      )}
    </div>
  );
}

type PickerProps = PickerActions & { api: PixelsApi; viewport: Size; image: PixelImage };

/** A click holds the color under the cursor, ready to be copied in any format. */
function Picker({ api, viewport, image, onHold, onDone }: PickerProps) {
  const t = useT();
  const [cursor, setCursor] = useState<Point | null>(null);
  const [held, setHeld] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // The pixel the point is inside, not the nearest boundary as a selection uses.
  const pixelAt = ({ x, y }: Point) =>
    clampToImage(
      {
        x: Math.floor((x * image.width) / viewport.width),
        y: Math.floor((y * image.height) / viewport.height),
      },
      { width: image.width - 1, height: image.height - 1 },
    );
  const pixel = cursor && pixelAt(cursor);
  const color = pixel && pixelColor(image, pixel);

  async function copy(value: string) {
    setCopied(null);
    setFailure(null);
    try {
      await api.copyText(value);
      setCopied(value);
    } catch (reason) {
      setFailure(t('palette.copyFailed', { reason: String(reason) }));
    }
  }

  return (
    <div
      className="tool picker"
      aria-label={t('design.tools')}
      onPointerMove={(event) => {
        if (!held) setCursor(at(event));
      }}
      onPointerUp={(event) => {
        if (held || event.button !== 0) return;
        setCursor(at(event));
        setHeld(true);
        onHold(pixelColor(image, pixelAt(at(event))));
      }}
    >
      {cursor && pixel && color && (
        <div
          className={held ? 'loupe held' : 'loupe'}
          style={{
            left: cursor.x,
            top: cursor.y,
            // Beside the cursor, on the other side near the right and bottom edges.
            transform: `translate(${cursor.x > viewport.width * 0.75 ? 'calc(-100% - 16px)' : '16px'}, ${
              cursor.y > viewport.height * 0.7 ? 'calc(-100% - 16px)' : '16px'
            })`,
          }}
        >
          <Magnifier image={image} pixel={pixel} />
          <output className="picked">
            <span className="swatch" style={{ background: color }} />
            <span className="formats">
              {Object.entries(colorFormats(color)).map(([format, value]) =>
                held ? (
                  <button key={format} type="button" aria-label={t('palette.copy', { value })} onClick={() => void copy(value)}>
                    {value}
                  </button>
                ) : (
                  <span key={format}>{value}</span>
                ),
              )}
            </span>
          </output>
          {held && (
            <button type="button" onClick={() => onDone(color)}>
              {t('picker.done')}
            </button>
          )}
          {copied && <span role="status">{t('palette.copied', { value: copied })}</span>}
          {failure && <span role="alert">{failure}</span>}
        </div>
      )}
    </div>
  );
}
