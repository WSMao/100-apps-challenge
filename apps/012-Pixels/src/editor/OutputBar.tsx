import { useEffect, useState } from 'react';
import { composite, isSaved, type AnnotationDocument } from '../annotation/document';
import { useT, type Key, type Message } from '../i18n';
import type { PixelsApi } from '../ipc/pixels';
import { saveTarget } from '../output/saveTarget';
import type { ImageFormat, Settings } from '../settings/settings';
import { Icon } from '../ui/icons';

interface Props {
  api: PixelsApi;
  document: AnnotationDocument;
  /** `written` is the value of the document that is now in a file. */
  onSaved(written: AnnotationDocument): void;
  settings: Pick<Settings, 'saveFolder' | 'filenamePattern' | 'format'>;
}

/** What happened to the document as it was at the time; hidden once it is edited. */
interface Outcome {
  of: AnnotationDocument['annotations'];
  failed: boolean;
  text: Message;
}

/** Copy, save and save as for the document in the editor. */
export function OutputBar({ api, document, onSaved, settings }: Props) {
  const t = useT();
  // The format for this window; changing the default in the settings replaces it.
  const [format, setFormat] = useState(settings.format);
  useEffect(() => setFormat(settings.format), [settings.format]);
  const [busy, setBusy] = useState(false);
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

  const save = (write: (...args: Parameters<PixelsApi['saveImageAs']>) => Promise<string | null>) =>
    run('output.saveFailed', async () => {
      const path = await write(composite(document), await target());
      if (path === null) return null;
      onSaved(document);
      return ['output.savedTo', { path }];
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
      <span className={isSaved(document) ? 'save-state saved' : 'save-state'}>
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
      <button disabled={busy} onClick={() => save(api.saveImageAs)}>
        {t('output.saveAs')}
      </button>
      <button className="primary" disabled={busy} onClick={() => save(api.saveImage)}>
        <Icon name="save" />
        {t('output.save')}
      </button>
    </div>
  );
}
