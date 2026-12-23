import { useState, type CSSProperties } from 'react';
import { useT, type Key } from '../i18n';
import type { PixelImage, PixelsApi } from '../ipc/pixels';
import { fileName } from '../output/fileName';
import type { Settings } from '../settings/settings';

interface Props {
  api: PixelsApi;
  /** The captured pixels. */
  image: PixelImage;
  settings: Settings;
  /** Places the toolbar beside the selection. */
  style: CSSProperties;
  onSaveFolder(folder: string | null): void;
  onClose(): void;
}

/** What can be done with a capture without going to the editor. */
export function CaptureToolbar({ api, image, settings, style, onSaveFolder, onClose }: Props) {
  const t = useT();
  const [menu, setMenu] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const { saveFolder: folder, filenamePattern, format } = settings;

  async function run(message: Key, action: () => Promise<void>) {
    setFailure(null);
    try {
      await action();
    } catch (error) {
      setFailure(t(message, { reason: String(error) }));
    }
  }

  const share = (button: Element) =>
    run('share.failed', async () => {
      const { x, y, width, height } = button.getBoundingClientRect();
      const name = fileName(filenamePattern, new Date(), [], format);
      await api.shareImage(image, { folder, name, format }, { x, y, width, height });
    });

  const saveAs = () =>
    run('output.saveFailed', async () => {
      const existing = await api.savedFileNames(folder);
      const name = fileName(filenamePattern, new Date(), existing, format);
      if ((await api.saveImageAs(image, { folder, name, format })) === null) return;
      await api.captureSaved();
      onClose();
    });

  function choose(next: string | null) {
    setMenu(false);
    onSaveFolder(next);
  }

  return (
    <div
      className="capture-toolbar"
      role="toolbar"
      aria-label={t('capture.toolbar')}
      style={style}
    >
      <button type="button" onClick={(event) => void share(event.currentTarget)}>
        {t('share.button')}
      </button>
      <span className="split">
        <button type="button" onClick={() => void saveAs()}>
          {t('output.saveAs')}
        </button>
        <button
          type="button"
          aria-label={t('capture.saveFolderMenu')}
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
        >
          ▾
        </button>
        {menu && (
          <div className="folder-menu">
            <p>{t('settings.saveFolder', { folder: folder ?? t('settings.picturesFolder') })}</p>
            <button
              type="button"
              onClick={() =>
                void run('capture.pickFolderFailed', async () => {
                  const picked = await api.pickFolder();
                  if (picked) choose(picked);
                })
              }
            >
              {t('settings.pickFolder')}
            </button>
            <button type="button" disabled={folder === null} onClick={() => choose(null)}>
              {t('settings.resetFolder')}
            </button>
          </div>
        )}
      </span>
      <button type="button" onClick={onClose}>
        {t('capture.close')}
      </button>
      {failure && <span role="alert">{failure}</span>}
    </div>
  );
}
