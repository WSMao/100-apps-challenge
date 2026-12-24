import { keyOf } from '../ui/keys';
import { useEffect, useRef, useState } from 'react';
import { composite, isSaved, type AnnotationDocument } from '../annotation/document';
import { useT, type Key, type Message } from '../i18n';
import type { PixelsApi } from '../ipc/pixels';
import { saveTarget } from '../output/saveTarget';
import type { ImageFormat, Settings } from '../settings/settings';
import { Icon } from '../ui/icons';

interface Props {
  api: PixelsApi;
  document: AnnotationDocument;
  /** `written` is the value of the document that is now in the file at `path`. */
  onSaved(written: AnnotationDocument, path: string): void;
  settings: Pick<Settings, 'saveFolder' | 'filenamePattern' | 'format'>;
  /** Whether Cmd+C, Cmd+S and Cmd+Shift+S are ours; not while a dialog is up. */
  keys?: boolean;
}

/** What happened to the document as it was at the time; hidden once it is edited. */
interface Outcome {
  of: AnnotationDocument['annotations'];
  failed: boolean;
  text: Message;
}

/** Copy, save and save as for the document in the editor. */
export function OutputBar({ api, document, onSaved, settings, keys = true }: Props) {
  const t = useT();
  // The format for this window; changing the default in the settings replaces it.
  const [format, setFormat] = useState(settings.format);
  useEffect(() => setFormat(settings.format), [settings.format]);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const split = useRef<HTMLSpanElement>(null);
  // The save menu closes on a press anywhere else.
  useEffect(() => {
    if (!menu) return;
    const away = (event: PointerEvent) => {
      if (!split.current?.contains(event.target as Node)) setMenu(false);
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [menu]);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const shown = outcome?.of === document.annotations ? outcome : null;

  /** `action` returns what to report, or `null` if the user cancelled. */
  async function run(failure: Key, action: () => Promise<Message | null>) {
    const of = document.annotations;
    setBusy(true);
    setOutcome(null);
    try {
      const text = await action();
      if (text !== null) setOutcome({ of, failed: false, text });
    } catch (error) {
      setOutcome({ of, failed: true, text: [failure, { reason: String(error) }] });
    } finally {
      setBusy(false);
    }
  }

  /** The settings with the format picked for this window. */
  const chosen = { ...settings, format };
  const target = async () => saveTarget(chosen, await api.savedFileNames(chosen.saveFolder));

  const copy = () =>
    run('output.copyFailed', async () => {
      await api.copyImage(composite(document));
      return ['output.copied'];
    });

  /** Asks where, with the default folder and name suggested. */
  const saveAs = () =>
    run('output.saveFailed', async () => {
      const path = await api.saveImageAs(composite(document), await target());
      if (path === null) return null;
      onSaved(document, path);
      return ['output.savedTo', { path }];
    });

  /** Writes over the file it was saved to; asks where if it has none yet. */
  const save = () => {
    const path = document.savedPath;
    if (!path) return saveAs();
    return run('output.saveFailed', async () => {
      await api.overwriteImage(composite(document), path);
      onSaved(document, path);
      return ['output.savedTo', { path }];
    });
  };

  useEffect(() => {
    if (!keys) return;
    function onKey(event: KeyboardEvent) {
      // Text being typed keeps its own copy.
      const target = event.target;
      if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey || busy) return;
      const key = keyOf(event);
      if (key === 'c' && !event.shiftKey) void copy();
      else if (key === 's') void (event.shiftKey ? saveAs() : save());
      else return;
      event.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const share = (button: Element) =>
    run('share.failed', async () => {
      const { x, y, width, height } = button.getBoundingClientRect();
      const anchor = { x, y, width, height };
      await api.shareImage(composite(document), saveTarget(chosen), anchor);
      return null;
    });

  return (
    <div className="toolbar output-bar" role="toolbar" aria-label={t('output.toolbar')}>
      {/* Shown by the dot on the tab; said for screen readers. */}
      <span className="visually-hidden">
        {t(isSaved(document) ? 'output.saved' : 'output.unsaved')}
      </span>
      {shown && (
        <span className={shown.failed ? 'notice failed' : 'notice'} role={shown.failed ? 'alert' : 'status'}>
          {t(...shown.text)}
        </span>
      )}
      <label>
        <span className="visually-hidden">{t('output.format')}</span>
        <select value={format} onChange={(e) => setFormat(e.target.value as ImageFormat)}>
          <option value="png">PNG</option>
          <option value="jpg">JPG</option>
        </select>
      </label>
      <button disabled={busy} onClick={(event) => void share(event.currentTarget)}>
        <Icon name="share" />
        {t('share.button')}
      </button>
      <button disabled={busy} onClick={copy}>
        <Icon name="copy" />
        {t('output.copy')}
      </button>
      {/* Save as up front; plain save, also Cmd+S, under the arrow beside it. */}
      <span className="split-button" ref={split}>
        <button className="primary" disabled={busy} onClick={() => void saveAs()}>
          <Icon name="save" />
          {t('output.saveAs')}
        </button>
        <button
          className="primary split-toggle"
          aria-label={t('output.saveMenu')}
          title={t('output.saveMenu')}
          aria-expanded={menu}
          disabled={busy}
          onClick={() => setMenu(!menu)}
        >
          <Icon name="chevron" />
        </button>
        {menu && (
          <div className="split-menu">
            <button
              onClick={() => {
                setMenu(false);
                void save();
              }}
            >
              {t('output.save')}
              <kbd aria-hidden="true">{navigator.userAgent.includes('Mac') ? '⌘S' : 'Ctrl+S'}</kbd>
            </button>
          </div>
        )}
      </span>
    </div>
  );
}
