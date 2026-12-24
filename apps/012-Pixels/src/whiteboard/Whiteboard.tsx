import { useEffect, useState } from 'react';
import { createDocument, composite, type AnnotationDocument } from '../annotation/document';
import { Toolbar, type Tool } from '../editor/Toolbar';
import { useAnnotating } from '../editor/useAnnotating';
import { useT, type Message } from '../i18n';
import type { PixelsApi } from '../ipc/pixels';
import type { Size } from '../overlay/selection';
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
      setSession(null);
      void api.closeWhiteboard();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [api, session?.id]);

  async function save(document: AnnotationDocument) {
    setFailure(null);
    setSaving(true);
    try {
      await api.saveWhiteboard(composite(document));
      setSession(null);
    } catch (reason) {
      setFailure(['output.saveFailed', { reason }]);
    }
    setSaving(false);
  }

  if (!current) return null;
  return (
    <div className="whiteboard" onContextMenu={(event) => event.preventDefault()}>
      <canvas {...canvas} aria-label={t('whiteboard.canvas')} />
      <div className="whiteboard-bar">
        <Toolbar {...toolbar} tools={TOOLS} />
        <span className="divider" />
        <button type="button" className="primary" disabled={saving} onClick={() => void save(current)}>
          <Icon name="save" />
          {t('output.save')}
        </button>
        {failure && <p role="alert">{t(...failure)}</p>}
      </div>
      {textBox}
    </div>
  );
}
