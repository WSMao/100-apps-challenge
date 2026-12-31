import { useEffect, useRef, useState } from 'react';
import { createDocument, composite, type AnnotationDocument } from '../annotation/document';
import { Toolbar, type Tool } from '../editor/Toolbar';
import { useAnnotating } from '../editor/useAnnotating';
import { useT, type Message } from '../i18n';
import type { PixelsApi, WhiteboardCapture } from '../ipc/pixels';
import type { Size } from '../overlay/selection';
import type { Point } from '../annotation/document';
import { useFollowLanguage } from '../settings/useFollowLanguage';
import { Icon } from '../ui/icons';

/** One use of the whiteboard, from opening it to leaving it. */
interface Session {
  id: number;
  /** Its base is the live screen: nothing but transparency. */
  document: AnnotationDocument;
}

/** Mosaic, blur and crop work on a picture, and there is none under the drawings. */
const TOOLS: Tool[] = [
  'select',
  'pen',
  'line',
  'arrow',
  'rectangle',
  'text',
  'highlighter',
  'marker',
];

const blank = ({ width, height }: Size) =>
  createDocument({ width, height, data: new Uint8ClampedArray(width * height * 4) });

/** The annotation tools over the live screen, on the window that covers it. */
export function Whiteboard({ api }: { api: PixelsApi }) {
  const t = useT();
  useFollowLanguage(api);
  const [session, setSession] = useState<Session | null>(null);
  const [failure, setFailure] = useState<Message | null>(null);
  const [saving, setSaving] = useState(false);
  const [captured, setCaptured] = useState(false);
  const [menu, setMenu] = useState(false);
  /** Choosing the region to capture: `null` until the drag starts. */
  const [region, setRegion] = useState<{ from: Point; to: Point } | null | false>(false);
  const surface = useRef<HTMLDivElement>(null);
  const current = session?.document ?? null;
  const { toolbar, canvas, textBox } = useAnnotating({
    id: session?.id ?? null,
    current,
    documentOf: (id) => (session?.id === id ? session.document : undefined),
    write: (id, document) => setSession((now) => (now?.id === id ? { id, document } : now)),
    initialTool: 'pen',
    tools: TOOLS,
    escapeSelects: false,
  });

  useEffect(() => {
    let opened = 0;
    const opening = api.onWhiteboardOpened((size) => {
      opened += 1;
      setFailure(null);
      setSaving(false);
      setCaptured(false);
      setRegion(false);
      setSession({ id: opened, document: blank(size) });
    });
    return () => void opening.then((stop) => stop());
  }, [api]);

  // Once the empty board is on the canvas, so the last drawings never flash.
  useEffect(() => {
    if (session) void api.revealWhiteboard();
  }, [api, session?.id]);

  // Escape in the text box only discards what is being typed there.
  useEffect(() => {
    if (!session) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.target instanceof HTMLTextAreaElement) return;
      // Choosing a region, Esc only stops that.
      if (region !== false) {
        setRegion(false);
        return;
      }
      if (menu) {
        setMenu(false);
        return;
      }
      setSession(null);
      void api.closeWhiteboard();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [api, session?.id, region, menu]);

  /** The screen with the drawings into the editor; the whiteboard stays up for more. */
  async function capture(document: AnnotationDocument, part?: WhiteboardCapture['part']) {
    setFailure(null);
    setCaptured(false);
    setSaving(true);
    try {
      await api.saveWhiteboard(composite(document), { part, keepOpen: true });
      setCaptured(true);
    } catch (reason) {
      setFailure(['whiteboard.captureFailed', { reason }]);
    }
    setSaving(false);
  }

  /** A point on the screen, in the drawing's pixels. */
  function pixelOf(clientX: number, clientY: number): Point {
    const view = surface.current?.querySelector('canvas');
    const box = view?.getBoundingClientRect();
    if (!view || !box?.width || !box.height) return { x: clientX, y: clientY };
    return { x: ((clientX - box.left) * view.width) / box.width, y: ((clientY - box.top) * view.height) / box.height };
  }

  if (!current) return null;
  return (
    <div className="whiteboard" ref={surface} onContextMenu={(event) => event.preventDefault()}>
      <canvas {...canvas} aria-label={t('whiteboard.canvas')} />
      {region !== false && (
        <div
          className="whiteboard-region"
          aria-label={t('whiteboard.pickRegion')}
          onPointerDown={(event) => {
            // Keeps the drag when the pointer leaves the window; a pointer that is gone has none.
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              // Nothing to keep.
            }
            const at = pixelOf(event.clientX, event.clientY);
            setRegion({ from: at, to: at });
          }}
          onPointerMove={(event) => {
            if (region) setRegion({ ...region, to: pixelOf(event.clientX, event.clientY) });
          }}
          onPointerUp={(event) => {
            if (!region) return;
            const to = pixelOf(event.clientX, event.clientY);
            setRegion(false);
            const xs = [region.from.x, to.x].map(Math.round).sort((a, b) => a - b);
            const ys = [region.from.y, to.y].map(Math.round).sort((a, b) => a - b);
            if (xs[0] === xs[1] || ys[0] === ys[1]) return;
            void capture(current, [Math.max(0, xs[0]), Math.max(0, ys[0]), xs[1], ys[1]]);
          }}
        >
          <p className="chip-label">{t('whiteboard.pickRegion')}</p>
          {region && <RegionMark from={region.from} to={region.to} surface={surface.current} />}
        </div>
      )}
      <div className="whiteboard-bar" hidden={region !== false}>
        <Toolbar {...toolbar} tools={TOOLS} />
        <span className="divider" />
        <span className="split-button">
          <button
            type="button"
            className="primary"
            disabled={saving}
            onClick={() => void capture(current)}
          >
            <Icon name="capture" />
            {t('whiteboard.capture')}
          </button>
          <button
            type="button"
            className="primary split-toggle"
            aria-label={t('whiteboard.captureMenu')}
            title={t('whiteboard.captureMenu')}
            aria-expanded={menu}
            disabled={saving}
            onClick={() => setMenu(!menu)}
          >
            <Icon name="chevron" />
          </button>
          {menu && (
            <div className="split-menu up">
              <button
                type="button"
                onClick={() => {
                  setMenu(false);
                  void capture(current);
                }}
              >
                {t('whiteboard.captureScreen')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenu(false);
                  setRegion(null);
                }}
              >
                {t('whiteboard.captureRegion')}
              </button>
            </div>
          )}
        </span>
        {captured && <p role="status">{t('whiteboard.captured')}</p>}
        {failure && <p role="alert">{t(...failure)}</p>}
      </div>
      {textBox}
    </div>
  );
}

/** The region being chosen, outlined on the screen. */
function RegionMark({ from, to, surface }: { from: Point; to: Point; surface: HTMLDivElement | null }) {
  const view = surface?.querySelector('canvas');
  const box = view?.getBoundingClientRect();
  const scale = view && box?.width ? box.width / view.width : 1;
  return (
    <div
      className="region-mark"
      style={{
        left: Math.min(from.x, to.x) * scale,
        top: Math.min(from.y, to.y) * scale,
        width: Math.abs(to.x - from.x) * scale,
        height: Math.abs(to.y - from.y) * scale,
      }}
    />
  );
}
