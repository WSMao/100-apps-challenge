import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type ReactNode } from 'react';
import type { Settings, VideoInfo } from '../shared/api.ts';
import { defaultLeap } from '../shared/leap.ts';
import { preferredHeight, qualityName } from '../shared/quality.ts';
import { fetchSettings, fetchVideoInfo, pickOutputFolder, saveSettings } from './api.ts';
import { CutModeField } from './CutModeField.tsx';
import { DefaultQualityField } from './DefaultQualityField.tsx';
import { enqueue } from './downloadQueue.ts';
import { DownloadsMenu } from './DownloadsMenu.tsx';
import { VideoEditor, wholeVideo, type Wanted } from './editor/VideoEditor.tsx';
import { ErrorAlert } from './ErrorAlert.tsx';
import { FileNameSettings } from './FileNameSettings.tsx';
import { HeaderMenu } from './HeaderMenu.tsx';
import { HelpNote } from './HelpNote.tsx';
import { icons } from './icons.tsx';
import { LeapField } from './LeapField.tsx';
import { OutputFolder } from './OutputFolder.tsx';
import { SupportedSites } from './SupportedSites.tsx';
import { TitleLanguageField } from './TitleLanguageField.tsx';
import { ToolStatus } from './ToolStatus.tsx';
import { Wordmark } from './Wordmark.tsx';

type Lookup =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'found'; video: VideoInfo }
  | { state: 'failed'; reason: string };

type Remembered = Pick<Settings, 'defaultHeight' | 'outputDir' | 'cutMode' | 'leap'>;

const isWebAddress = (text: string) => /^https?:\/\/\S+$/i.test(text);

/** The home folder the way Finder's users write it. */
const shortPath = (folder: string) => folder.replace(/^\/Users\/[^/]+(?=\/|$)/, '~');

const spinner = (
  <span aria-hidden="true" className="size-5 shrink-0 animate-spin rounded-full border-3 border-line border-t-accent" />
);

const bigButton = 'rounded-xl bg-accent font-bold text-ground disabled:opacity-50';

export function App() {
  const [url, setUrl] = useState('');
  /** The address moves into the header once a video has been read, and back when it is emptied. */
  const [working, setWorking] = useState(false);
  const [lookup, setLookup] = useState<Lookup>({ state: 'idle' });
  const latest = useRef(0);
  const field = useRef<HTMLInputElement>(null);
  const [settings, setSettings] = useState<Remembered>({ defaultHeight: 1080, outputDir: '', cutMode: 'precise', leap: defaultLeap });
  /** What was picked for this video. Undefined while the default is good enough. */
  const [picked, setPicked] = useState<number | null>();
  const [starting, setStarting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // One after another, so the last thing chosen is the last thing saved.
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  const { defaultHeight, outputDir, cutMode, leap } = settings;
  const video = lookup.state === 'found' ? lookup.video : null;
  const height = picked !== undefined ? picked : video ? preferredHeight(video.qualities, defaultHeight) : defaultHeight;

  useEffect(() => {
    fetchSettings().then(setSettings, (error: Error) => setProblem(error.message));
  }, []);

  function save(changes: Partial<Remembered>) {
    setSettings((settings) => ({ ...settings, ...changes }));
    saving.current = saving.current.then(() => saveSettings(changes)).catch((error: Error) => setProblem(error.message));
  }

  async function changeFolder() {
    setPicking(true);
    setProblem(null);
    try {
      const { outputDir } = await pickOutputFolder();
      setSettings((settings) => ({ ...settings, outputDir }));
    } catch (error) {
      setProblem((error as Error).message);
    }
    setPicking(false);
  }

  /** Forgets what was read and chosen for the address before. */
  function startOver(next: Lookup) {
    latest.current++;
    setLookup(next);
    setPicked(undefined);
    setAdded(null);
    setProblem(null);
  }

  function edit(text: string) {
    setUrl(text);
    if (text === '') setWorking(false);
    startOver({ state: 'idle' });
  }

  /** A pasted address takes the place of the one before it and is read at once. */
  function paste(event: ClipboardEvent) {
    const text = event.clipboardData.getData('text').trim();
    if (!isWebAddress(text)) return;
    event.preventDefault();
    setUrl(text);
    void lookUp(text);
  }

  /** Enter reads an address that was typed. */
  function submit(event: FormEvent) {
    event.preventDefault();
    if (url.trim() !== '') void lookUp(url);
  }

  async function lookUp(url: string) {
    startOver({ state: 'loading' });
    const asked = latest.current;
    let answer: Lookup;
    try {
      answer = { state: 'found', video: await fetchVideoInfo(url) };
    } catch (error) {
      answer = { state: 'failed', reason: (error as Error).message };
    }
    // Another address may have been pasted meanwhile; only the last one counts.
    if (asked !== latest.current) return;
    setLookup(answer);
    if (answer.state !== 'found') return;
    setWorking(true);
    // The keyboard belongs to the timeline from here on.
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /** Before the video is read it is the whole one in the default quality, and there is nothing left to edit. */
  async function download(wanted: Wanted) {
    const asked = latest.current;
    setStarting(true);
    setAdded(null);
    setProblem(null);
    try {
      await enqueue({ url: video?.url ?? url, height, cutMode, ...wanted });
      if (asked === latest.current) {
        if (!video) {
          startOver({ state: 'idle' });
          setUrl('');
          setWorking(false);
          field.current?.focus();
        }
        setAdded(qualityName(height));
      }
    } catch (error) {
      if (asked === latest.current) setProblem((error as Error).message);
    }
    setStarting(false);
  }

  const address = (className: string) => (
    <input
      ref={field}
      type="text"
      inputMode="url"
      aria-label="影片網址"
      placeholder="影片網址"
      // Emptied in the header, it goes on in the middle of the page.
      autoFocus={!working}
      value={url}
      onChange={(event) => edit(event.target.value)}
      onPaste={paste}
      className={`min-w-0 flex-1 bg-transparent text-ink outline-none ${className}`}
    />
  );

  const addedNote = added && (
    <p role="status" className="text-sm text-accent">
      已加入下載（{added}），點右上角的「下載項目」查看進度。
    </p>
  );
  const outcome: ReactNode = (
    <>
      {addedNote}
      {problem && <ErrorAlert>{problem}</ErrorAlert>}
    </>
  );

  const downloadAtOnce = (className: string) => (
    <button
      type="button"
      onClick={() => void download(wholeVideo)}
      disabled={starting || url.trim() === ''}
      className={`${bigButton} ${className}`}
    >
      下載影片
    </button>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <header className="relative flex flex-wrap items-center gap-x-4 gap-y-2 px-7 py-3.5">
        <button
          type="button"
          title="回到首頁"
          onClick={() => {
            edit('');
            field.current?.focus();
          }}
          className="min-h-11 text-lg font-bold"
        >
          AnyMedia
        </button>
        <div className="min-w-0 flex-1 max-sm:order-last max-sm:basis-full">
          {working && (
            <form
              onSubmit={submit}
              className="flex h-11 items-center gap-2.5 rounded-xl border border-transparent bg-surface px-3.5 text-muted focus-within:border-accent"
            >
              {icons.link}
              {address('')}
            </form>
          )}
        </div>
        <HeaderMenu label="設定" icon={icons.settings}>
          <div className="space-y-5">
            <DefaultQualityField value={defaultHeight} onChange={(defaultHeight) => save({ defaultHeight })} />
            <OutputFolder onSaved={(outputDir) => setSettings((settings) => ({ ...settings, outputDir }))} />
            <FileNameSettings />
            <TitleLanguageField
              onChanged={() => video && void lookUp(video.url)}
              onProblem={(reason) => setLookup({ state: 'failed', reason })}
            />
            <CutModeField value={cutMode} onChange={(cutMode) => save({ cutMode })} />
            <LeapField value={leap} onChange={(leap) => save({ leap })} />
          </div>
        </HeaderMenu>
        <DownloadsMenu />
      </header>

      {!working && (
        <main className="flex flex-1 flex-col items-center justify-center gap-7 px-7 pt-6 pb-24">
          <Wordmark />
          <form
            onSubmit={submit}
            className="flex w-full max-w-190 flex-wrap items-center gap-2.5 rounded-[18px] border-2 border-accent bg-surface p-2.5"
          >
            <span className="flex flex-1 basis-65 items-center gap-3 pl-3 text-muted">
              {lookup.state === 'loading' ? spinner : icons.link}
              {address('h-13 text-[19px]')}
            </span>
            {downloadAtOnce('h-13 px-6.5 text-[17px] max-sm:w-full')}
          </form>
          {/* Always there, so that nothing moves when it has something to say. */}
          <div className="flex min-h-6 flex-wrap items-center justify-center gap-x-3 text-muted">
            {lookup.state === 'loading' && (
              <>
                <p role="status">讀取中…</p>
                <p>可立即點擊下載影片</p>
              </>
            )}
            {lookup.state === 'idle' && url.trim() !== '' && <p>按 Enter 讀取影片並剪輯，或直接下載整支。</p>}
            {addedNote}
          </div>
          <div className="relative flex w-full max-w-190 flex-wrap items-center justify-center gap-x-7 text-muted">
            <span>畫質 {qualityName(defaultHeight)}</span>
            <button type="button" title="更改儲存位置" disabled={picking} onClick={() => void changeFolder()} className="min-h-11">
              儲存位置 <span className="break-all text-ink underline underline-offset-4">{shortPath(outputDir)}</span>
            </button>
            <HeaderMenu label="查看支援的網站" place="inset-x-0 top-full">
              <SupportedSites />
            </HeaderMenu>
            {(problem || lookup.state === 'failed') && (
              <div className="absolute inset-x-0 top-full space-y-2 pt-4">
                {lookup.state === 'failed' && <ErrorAlert>{lookup.reason}</ErrorAlert>}
                {problem && <ErrorAlert>{problem}</ErrorAlert>}
              </div>
            )}
          </div>
        </main>
      )}

      {working && (
        <main className="flex-1 px-7 pt-3.5 pb-7">
          {!video && (
            <div className="mx-auto flex max-w-xl flex-col items-center gap-5 pt-[18vh] text-center">
              {lookup.state === 'loading' && (
                <div className="flex items-center gap-3 text-lg">
                  {spinner}
                  <p role="status">讀取中…</p>
                </div>
              )}
              {lookup.state === 'failed' && <ErrorAlert>{lookup.reason}</ErrorAlert>}
              {lookup.state !== 'failed' && (
                <p className="text-muted">
                  {lookup.state === 'idle' ? '按 Enter 讀取影片並剪輯，或直接下載整支。' : '可立即點擊下載影片'}
                </p>
              )}
              {lookup.state !== 'failed' && downloadAtOnce('h-13 px-8 text-[17px]')}
              {problem && <ErrorAlert>{problem}</ErrorAlert>}
            </div>
          )}
          {video && (
            <VideoEditor
              // Another reading is another video: what was cut before does not apply.
              key={latest.current}
              video={video}
              leap={leap}
              busy={starting}
              onDownload={(wanted) => void download(wanted)}
              quality={
                <div className="text-sm text-muted">
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor="quality">畫質</label>
                    <HelpNote about="畫質">較高畫質有時只有 QuickTime 不支援的格式（VP9、AV1），下載整支時會自動轉檔，需要多等一會，檔案也會比較大。</HelpNote>
                  </div>
                  <select
                    id="quality"
                    aria-label="下載畫質"
                    value={String(height)}
                    onChange={(event) => setPicked(event.target.value === 'null' ? null : Number(event.target.value))}
                    className="mt-1.5 h-12 w-full rounded-[10px] border border-line bg-surface px-3 text-base text-ink"
                  >
                    <option value="null">{qualityName(null)}</option>
                    {video.qualities.map(({ height }) => (
                      <option key={height} value={height}>
                        {qualityName(height)}
                      </option>
                    ))}
                  </select>
                </div>
              }
            >
              <button
                type="button"
                title="更改儲存位置"
                disabled={picking}
                onClick={() => void changeFolder()}
                className="flex min-h-15 w-full items-center gap-3 rounded-[10px] border border-line px-3.5 py-2 text-left hover:border-muted"
              >
                {icons.folder}
                <span className="min-w-0 flex-1 leading-snug break-all">
                  <span className="block text-[13px] text-muted">儲存位置</span>
                  {shortPath(outputDir)}
                </span>
                <span className="text-sm text-accent">更改</span>
              </button>
              {outcome}
            </VideoEditor>
          )}
        </main>
      )}
      <ToolStatus />
    </div>
  );
}
