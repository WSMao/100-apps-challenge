import { useEffect, useRef, useState } from 'react';
import {
  composite,
  createBoard,
  createDocument,
  isSaved,
  pictureOf,
  type Annotation,
  type AnnotationDocument,
  type Point,
} from '../annotation/document';
import { useT, type Message } from '../i18n';
import type { PixelImage, PixelsApi } from '../ipc/pixels';
import { saveTarget } from '../output/saveTarget';
import { SettingsDialog } from '../settings/SettingsDialog';
import { useSettings } from '../settings/useSettings';
import { ScreenPermissionGuide } from './ScreenPermissionGuide';
import { decodeImage } from './decodeImage';
import { OutputBar } from './OutputBar';
import { ConfirmDialog } from './ConfirmDialog';
import { Palette } from './Palette';
import { TabBar } from './TabBar';
import {
  activeTab,
  closeAllTabs,
  closeTab,
  importImages,
  markTabSaved,
  NO_TABS,
  openBlankTab,
  openTab,
  selectTab,
  unsavedCount,
  updateTab,
} from './tabs';
import { Toolbar } from './Toolbar';
import { BoardSizeDialog } from './BoardSizeDialog';
import { useZoom } from './useZoom';
import { Icon } from '../ui/icons';
import { useAnnotating } from './useAnnotating';
import { useImport } from './useImport';

interface Props {
  api: PixelsApi;
  /** Reads an image file; tests stand in for the webview's decoders. */
  decode?: (file: File) => Promise<PixelImage>;
}

/** What the greyed-out output bar holds while no picture is in view. */
const NOTHING = createDocument({ width: 1, height: 1, data: new Uint8ClampedArray(4) });

export function Editor({ api, decode = decodeImage }: Props) {
  const t = useT();
  const [tabs, setTabs] = useState(NO_TABS);
  const tab = activeTab(tabs);
  const current = tab?.document ?? null;
  const [confirming, setConfirming] = useState<{ close: number } | 'quit' | 'closeAll' | null>(null);
  /** Where the tabs' menu was opened, by a right click on a tab. */
  const [tabMenu, setTabMenu] = useState<{ left: number; top: number } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [importFailure, setImportFailure] = useState<Message | null>(null);
  // Decoding takes a while: what follows it must see the tabs of that moment.
  const latestTabs = useRef(tabs);
  latestTabs.current = tabs;
  const [showSettings, setShowSettings] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  /** Where the board's menu was opened, by a right click where nothing is. */
  const [boardMenu, setBoardMenu] = useState<{
    left: number;
    top: number;
    /** What 複製 copies: the picture right-clicked, else the whole board. */
    picture?: Annotation;
    overMark: boolean;
  } | null>(null);
  const [sizingBoard, setSizingBoard] = useState(false);
  const preferences = useSettings(api);
  const { settings, update } = preferences;
  const lastStyle = settings?.style;

  const { toolbar, canvas, stage: around, textBox, style, setStyle, pick, pointOn, boardSize, resizeBoard } = useAnnotating({
    id: tabs.activeId,
    current,
    documentOf: (id) => tabs.tabs.find((t) => t.id === id)?.document ?? undefined,
    write: (id, next) => setTabs((now) => updateTab(now, id, () => next)),
    keys: !(confirming || showSettings || showPalette || sizingBoard),
    remember: (style) => update({ style }),
    onBoardMenu: ({ clientX, clientY, picture, overMark }) =>
      setBoardMenu({ left: clientX, top: clientY, picture, overMark }),
  });

  const { stage, zoom, canvasStyle } = useZoom(tab?.id, boardSize);

  // A menu closes on a press anywhere else, or Esc.
  useEffect(() => {
    if (!boardMenu && !tabMenu) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      if (event.target instanceof Element && event.target.closest('.context-menu')) return;
      setBoardMenu(null);
      setTabMenu(null);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, [boardMenu, tabMenu]);

  // The style last drawn with, once the file is read.
  useEffect(() => {
    if (lastStyle) setStyle(lastStyle);
  }, [lastStyle === undefined]);

  const [needsPermission, setNeedsPermission] = useState(false);
  const unsaved = unsavedCount(tabs);

  /** The newest document from the inbox, which the capture toolbar is about. */
  const captured = useRef<AnnotationDocument | null>(null);
  /** Loading takes a while: what concerns the loaded image waits for it. */
  const loading = useRef(Promise.resolve());

  useEffect(() => {
    async function load() {
      // Several images may be waiting, and each gets its own tab.
      for (let image = await api.takeImage(); image; image = await api.takeImage()) {
        const document = createBoard(image);
        captured.current = document;
        setTabs((now) => openTab(now, document));
        setFailure(null);
        setImportFailure(null);
        setNeedsPermission(false);
      }
    }
    const queueLoad = () => void (loading.current = loading.current.then(load));
    const markCaptureSaved = () =>
      void loading.current.then(() => {
        const written = captured.current;
        if (written) setTabs((now) => markTabSaved(now, written));
      });
    const subscriptions = [
      api.onImageAdded(queueLoad),
      api.onCaptureSaved(markCaptureSaved),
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
      api.onSaveFolderChosen((saveFolder) => update({ saveFolder })),
      api.onColorPicked((color) => {
        update(({ palette }) => ({ palette: [color, ...palette.filter((c) => c !== color)] }));
        setShowSettings(false);
        setShowPalette(true);
      }),
    ];
    queueLoad();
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

  /**
   * Imports the files into the tab `target` (`null` for a new one), or, if `target` is
   * `'each'`, each into a tab of its own.
   */
  async function importFiles(files: File[], target: number | null | 'each', centre?: Point) {
    setImportFailure(null);
    const results = await Promise.allSettled(files.map((file) => decode(file)));
    const images = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    const unread = files.filter((_, i) => results[i].status === 'rejected').map((f) => f.name);
    if (unread.length > 0) {
      setImportFailure(['import.unreadable', { name: unread.join(', ') }]);
    }
    if (images.length === 0) return;
    if (target === 'each') {
      for (const image of images) {
        setTabs((now) => importImages(now, null, [image], style));
      }
      return;
    }
    const before = latestTabs.current;
    setTabs((now) => importImages(now, target, images, style, centre));
    // A new layer is left selected, ready to be placed.
    const after = activeTab(importImages(before, target, images, style, centre))?.document;
    const added = after?.annotations.at(-1);
    if (added && target === before.activeId) {
      pick(added.id);
    }
  }

  const blocked = () => !!confirming || showSettings || showPalette;

  useImport({
    onPaste(files) {
      if (blocked()) return;
      if (files.length === 0) setImportFailure(['import.noImage']);
      else void importFiles(files, tabs.activeId);
    },
    onDrop(files, target, at) {
      if (blocked()) return;
      if (target.closest('.tabs')) return void importFiles(files, 'each');
      void importFiles(files, tabs.activeId, pointOn(target, at));
    },
  });

  /** Saving every unsaved tab before closing them all; `failed` lists those that were not. */
  const [savingAll, setSavingAll] = useState<{ busy: boolean; failed: string | null }>({
    busy: false,
    failed: null,
  });

  /**
   * Saves every unsaved tab, then closes them all. One that was saved before is written
   * over; the rest go into one folder, asked for once, named by the naming rule. If any
   * fails, nothing is closed, and the dialog says which.
   */
  async function saveAllThenClose() {
    if (!settings) return;
    const pending = tabs.tabs.filter((tab) => tab.document && !isSaved(tab.document));
    let folder: string | null = null;
    if (pending.some((tab) => !tab.document!.savedPath)) {
      folder = await api.pickFolder();
      if (folder === null) return;
    }
    setSavingAll({ busy: true, failed: null });
    const failed: string[] = [];
    for (const { id, document } of pending) {
      try {
        const image = composite(document!);
        let path = document!.savedPath;
        if (path) await api.overwriteImage(image, path);
        else {
          const place = { ...settings, saveFolder: folder };
          path = await api.saveImage(image, saveTarget(place, await api.savedFileNames(folder)));
        }
        setTabs((now) => markTabSaved(now, document!, path));
      } catch {
        failed.push(t('tabs.title', { number: id }));
      }
    }
    if (failed.length > 0) return setSavingAll({ busy: false, failed: failed.join('、') });
    setSavingAll({ busy: false, failed: null });
    setTabs(closeAllTabs);
    setConfirming(null);
  }

  function requestClose(id: number) {
    const closing = tabs.tabs.find((t) => t.id === id)!;
    if (!closing.document || isSaved(closing.document)) setTabs((now) => closeTab(now, id));
    else setConfirming({ close: id });
  }

  return (
    <main className="editor">
      <header className="editor-header">
        <TabBar
          tabs={tabs.tabs}
          activeId={tabs.activeId}
          onSelect={(id) => setTabs((now) => selectTab(now, id))}
          onClose={requestClose}
          onNew={() => setTabs(openBlankTab)}
          onMenu={({ clientX, clientY }) => setTabMenu({ left: clientX, top: clientY })}
        />
        {/* Not before the file is read, which says where to save. */}
        {/* With no picture in view the bar stays, greyed out. */}
        {settings && (
          <fieldset className="idle" disabled={!current}>
            <OutputBar
              api={api}
              document={current ?? NOTHING}
              settings={settings}
              keys={!!current && !(confirming || showSettings || showPalette)}
              // Another tab may be in view by the time the file is written.
              onSaved={(written, path) => setTabs((now) => markTabSaved(now, written, path))}
            />
          </fieldset>
        )}
      </header>
      <div className="editor-tools">
        <fieldset className="idle" disabled={!current}>
          <Toolbar {...toolbar} />
        </fieldset>
        {settings && (
          <button
            type="button"
            className="open-palette"
            onClick={() => setShowPalette(true)}
          >
            <Icon name="palette" />
            {t('palette.title')}
          </button>
        )}
        <button
          type="button"
          className="icon-button"
          aria-label={t('action.colorPicker')}
          title={t('action.colorPicker')}
          onClick={() => void api.startColorPicker()}
        >
          <Icon name="picker" />
        </button>
      </div>
      {confirming === 'quit' && unsaved > 0 && (
        <ConfirmDialog
          message={t('confirm.quitMessage', { count: unsaved })}
          action={t('confirm.quit')}
          onConfirm={() => void api.quit()}
          onCancel={() => setConfirming(null)}
        />
      )}
      {tabMenu && (
        <div className="context-menu" role="menu" style={tabMenu}>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setTabMenu(null);
              setConfirming('closeAll');
            }}
          >
            {t('tabs.closeAll')}
          </button>
        </div>
      )}
      {confirming === 'closeAll' && (
        <ConfirmDialog
          message={
            unsaved > 0
              ? t('confirm.closeAllUnsaved', { count: tabs.tabs.length, unsaved })
              : t('confirm.closeAllMessage', { count: tabs.tabs.length })
          }
          action={t(unsaved > 0 ? 'confirm.closeAllDiscard' : 'confirm.closeAll')}
          onConfirm={() => {
            setTabs(closeAllTabs);
            setConfirming(null);
          }}
          onCancel={() => {
            setConfirming(null);
            setSavingAll({ busy: false, failed: null });
          }}
          also={unsaved > 0 && settings ? { label: t('confirm.saveAllClose'), onClick: () => void saveAllThenClose() } : undefined}
          busy={savingAll.busy}
          problem={savingAll.failed && t('confirm.saveAllFailed', { titles: savingAll.failed })}
        />
      )}
      {confirming && typeof confirming === 'object' && (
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
      <div
        {...(current ? around : {})}
        className={zoom === 1 ? 'editor-stage' : 'editor-stage zoomed'}
        ref={stage}
      >
        {failure && (
          <p className="banner" role="alert">
            {t('editor.captureFailed', { reason: failure })}
          </p>
        )}
        {importFailure && (
          <p className="banner" role="alert">
            {t(...importFailure)}
          </p>
        )}
        {needsPermission && (
          <ScreenPermissionGuide onOpenSettings={() => void api.openScreenRecordingSettings()} />
        )}
        {current ? (
          <>
            <canvas
              {...canvas}
              style={{ ...canvas.style, ...canvasStyle() }}
              aria-label={t('editor.canvas')}
            />
            {textBox}
          </>
        ) : (
          !needsPermission && (
            <p className="empty">
              {tab
                ? t('editor.blankTab', { keys: api.platform === 'macos' ? 'Cmd+V' : 'Ctrl+V' })
                : t('editor.noCapture')}
            </p>
          )
        )}
      </div>
      {boardMenu && (
        <div className="context-menu" role="menu" style={{ left: boardMenu.left, top: boardMenu.top }}>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const { picture } = boardMenu;
              setBoardMenu(null);
              if (!current) return;
              // Like Cmd+C, but of the one picture when one was right-clicked.
              void api.copyImage(picture ? pictureOf(picture) : composite(current)).catch(() => {});
            }}
          >
            {t(boardMenu.picture ? 'board.copyPicture' : 'board.copyBoard')}
          </button>
          {!boardMenu.overMark && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setBoardMenu(null);
                setSizingBoard(true);
              }}
            >
              {t('board.menu')}
            </button>
          )}
        </div>
      )}
      {sizingBoard && boardSize && (
        <BoardSizeDialog
          {...boardSize}
          onApply={(width, height) => {
            resizeBoard(width, height);
            setSizingBoard(false);
          }}
          onCancel={() => setSizingBoard(false)}
        />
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
