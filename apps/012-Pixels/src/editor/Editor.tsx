import { useEffect, useState } from 'react';
import { createDocument, isSaved, markSaved } from '../annotation/document';
import { useT } from '../i18n';
import type { PixelsApi } from '../ipc/pixels';
import { SettingsDialog } from '../settings/SettingsDialog';
import { useSettings } from '../settings/useSettings';
import { ScreenPermissionGuide } from './ScreenPermissionGuide';
import { OutputBar } from './OutputBar';
import { ConfirmDialog } from './ConfirmDialog';
import { Palette } from './Palette';
import { TabBar } from './TabBar';
import { activeTab, closeTab, NO_TABS, openTab, selectTab, unsavedCount, updateTab } from './tabs';
import { Toolbar } from './Toolbar';
import { useAnnotating } from './useAnnotating';

export function Editor({ api }: { api: PixelsApi }) {
  const t = useT();
  const [tabs, setTabs] = useState(NO_TABS);
  const tab = activeTab(tabs);
  const current = tab?.document ?? null;
  const [confirming, setConfirming] = useState<{ close: number } | 'quit' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const preferences = useSettings(api);
  const { settings, update } = preferences;
  const lastStyle = settings?.style;

  const { toolbar, canvas, textBox, setStyle } = useAnnotating({
    id: tabs.activeId,
    current,
    documentOf: (id) => tabs.tabs.find((t) => t.id === id)?.document,
    write: (id, next) => setTabs((now) => updateTab(now, id, () => next)),
    keys: !(confirming || showSettings || showPalette),
    remember: (style) => update({ style }),
  });

  // The style last drawn with, once the file is read.
  useEffect(() => {
    if (lastStyle) setStyle(lastStyle);
  }, [lastStyle === undefined]);

  const [needsPermission, setNeedsPermission] = useState(false);
  const unsaved = unsavedCount(tabs);

  useEffect(() => {
    async function load() {
      // Several images may be waiting, and each gets its own tab.
      for (let image = await api.takeImage(); image; image = await api.takeImage()) {
        const document = createDocument(image);
        setTabs((now) => openTab(now, document));
        setFailure(null);
        setNeedsPermission(false);
      }
    }
    const subscriptions = [
      api.onImageAdded(load),
      api.onCaptureFailed(setFailure),
      api.onScreenPermissionRequired(() => setNeedsPermission(true)),
      api.onQuitRequested(() => {
        // The palette would otherwise lie over the question.
        setShowPalette(false);
        setConfirming('quit');
      }),
      api.onOpenSettings(() => {
        setShowPalette(false);
        setShowSettings(true);
      }),
      api.onColorPicked((color) => {
        update(({ palette }) => ({ palette: [color, ...palette.filter((c) => c !== color)] }));
        setShowSettings(false);
        setShowPalette(true);
      }),
    ];
    void load();
    return () => {
      for (const subscription of subscriptions) void subscription.then((stop) => stop());
    };
  }, [api, update]);

  useEffect(() => {
    void api.setUnsaved(unsaved > 0);
  }, [api, unsaved > 0]);

  // Everything may have been saved since the app asked.
  useEffect(() => {
    if (confirming === 'quit' && unsaved === 0) void api.quit();
  }, [confirming, unsaved]);

  function requestClose(id: number) {
    const closing = tabs.tabs.find((t) => t.id === id)!;
    if (isSaved(closing.document)) setTabs((now) => closeTab(now, id));
    else setConfirming({ close: id });
  }

  return (
    <main className="editor">
      {failure && <p role="alert">{t('editor.captureFailed', { reason: failure })}</p>}
      {needsPermission && (
        <ScreenPermissionGuide onOpenSettings={() => void api.openScreenRecordingSettings()} />
      )}
      {tabs.tabs.length > 0 && (
        <TabBar
          tabs={tabs.tabs}
          activeId={tabs.activeId}
          onSelect={(id) => setTabs((now) => selectTab(now, id))}
          onClose={requestClose}
        />
      )}
      {confirming === 'quit' && unsaved > 0 && (
        <ConfirmDialog
          message={t('confirm.quitMessage', { count: unsaved })}
          action={t('confirm.quit')}
          onConfirm={() => void api.quit()}
          onCancel={() => setConfirming(null)}
        />
      )}
      {confirming && confirming !== 'quit' && (
        <ConfirmDialog
          message={t('confirm.closeMessage', {
            title: t('tabs.title', { number: confirming.close }),
          })}
          action={t('confirm.close')}
          onConfirm={() => {
            setTabs((now) => closeTab(now, confirming.close));
            setConfirming(null);
          }}
          onCancel={() => setConfirming(null)}
        />
      )}
      {current ? (
        <>
          <Toolbar {...toolbar} />
          {/* Not before the file is read, which says where to save. */}
          {settings && (
            <OutputBar
              api={api}
              document={current}
              settings={settings}
              // Another tab may be in view by the time the file is written.
              onSaved={(written) =>
                setTabs((now) => {
                  const of = now.tabs.find((t) => t.document.base === written.base);
                  return of ? updateTab(now, of.id, (d) => markSaved(d, written)) : now;
                })
              }
            />
          )}
          <canvas {...canvas} aria-label={t('editor.canvas')} />
          {textBox}
        </>
      ) : (
        !needsPermission && <p>{t('editor.noCapture')}</p>
      )}
      {settings && (
        <button type="button" className="open-palette" onClick={() => setShowPalette(true)}>
          {t('palette.title')}
        </button>
      )}
      {showPalette && settings && (
        <Palette
          api={api}
          colors={settings.palette}
          onDelete={(color) =>
            update(({ palette }) => ({ palette: palette.filter((c) => c !== color) }))
          }
          onClose={() => setShowPalette(false)}
        />
      )}
      {showSettings && settings && (
        <SettingsDialog
          {...preferences}
          settings={settings}
          api={api}
          onClose={() => setShowSettings(false)}
        />
      )}
    </main>
  );
}
