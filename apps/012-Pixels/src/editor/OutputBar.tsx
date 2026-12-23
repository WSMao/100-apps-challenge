import { useEffect, useState } from 'react';
import { composite, isSaved, type AnnotationDocument } from '../annotation/document';
import type { PixelsApi } from '../ipc/pixels';
import { fileName } from '../output/fileName';
import type { ImageFormat, Settings } from '../settings/settings';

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
  text: string;
}

/** Copy, save and save as for the document in the editor. */
export function OutputBar({ api, document, onSaved, settings }: Props) {
  // The format for this window; changing the default in the settings replaces it.
  const [format, setFormat] = useState(settings.format);
  useEffect(() => setFormat(settings.format), [settings.format]);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const shown = outcome?.of === document.annotations ? outcome : null;

  /** `action` returns what to report, or `null` if the user cancelled. */
  async function run(failure: string, action: () => Promise<string | null>) {
    const of = document.annotations;
    setBusy(true);
    setOutcome(null);
    try {
      const text = await action();
      if (text !== null) setOutcome({ of, failed: false, text });
    } catch (error) {
      setOutcome({ of, failed: true, text: `${failure}：${String(error)}` });
    } finally {
      setBusy(false);
    }
  }

  async function target() {
    const { saveFolder: folder, filenamePattern } = settings;
    const existing = await api.savedFileNames(folder);
    return { folder, name: fileName(filenamePattern, new Date(), existing, format), format };
  }

  const copy = () =>
    run('複製失敗', async () => {
      await api.copyImage(composite(document));
      return '已複製到剪貼簿';
    });

  const save = (write: (...args: Parameters<PixelsApi['saveImageAs']>) => Promise<string | null>) =>
    run('存檔失敗', async () => {
      const path = await write(composite(document), await target());
      if (path === null) return null;
      onSaved(document);
      return `已存到 ${path}`;
    });

  return (
    <div className="toolbar" role="toolbar" aria-label="輸出">
      <button disabled={busy} onClick={copy}>
        複製
      </button>
      <button disabled={busy} onClick={() => save(api.saveImage)}>
        存檔
      </button>
      <button disabled={busy} onClick={() => save(api.saveImageAs)}>
        另存新檔
      </button>
      <label>
        格式
        <select value={format} onChange={(e) => setFormat(e.target.value as ImageFormat)}>
          <option value="png">PNG</option>
          <option value="jpg">JPG</option>
        </select>
      </label>
      <span>{isSaved(document) ? '已存檔' : '未存檔'}</span>
      {shown && <span role={shown.failed ? 'alert' : 'status'}>{shown.text}</span>}
    </div>
  );
}
