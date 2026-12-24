import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import type { VideoInfo } from '../shared/api.ts';
import { preferredHeight, qualityName, type DefaultHeight } from '../shared/quality.ts';
import { fetchSettings, fetchVideoInfo, saveSettings } from './api.ts';
import { DefaultQualityField } from './DefaultQualityField.tsx';
import { enqueue } from './downloadQueue.ts';
import { DownloadsMenu } from './DownloadsMenu.tsx';
import { ErrorAlert } from './ErrorAlert.tsx';
import { FileNameSettings } from './FileNameSettings.tsx';
import { HeaderMenu } from './HeaderMenu.tsx';
import { OutputFolder } from './OutputFolder.tsx';
import { SupportedSites } from './SupportedSites.tsx';
import { TitleLanguageField } from './TitleLanguageField.tsx';
import { ToolStatus } from './ToolStatus.tsx';
import { VideoCard, wholeVideo, type Clip } from './VideoCard.tsx';

type Lookup =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'found'; video: VideoInfo }
  | { state: 'failed'; reason: string };

const isWebAddress = (text: string) => /^https?:\/\/\S+$/i.test(text);

export function App() {
  const [url, setUrl] = useState('');
  const [lookup, setLookup] = useState<Lookup>({ state: 'idle' });
  const latest = useRef(0);
  const [clip, setClip] = useState<Clip>(wholeVideo);
  const [defaultHeight, setDefaultHeight] = useState<DefaultHeight>(1080);
  /** What was picked for this video. Undefined while the default is good enough. */
  const [picked, setPicked] = useState<number | null>();
  const [starting, setStarting] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const video = lookup.state === 'found' ? lookup.video : null;
  const height = picked !== undefined ? picked : video ? preferredHeight(video.qualities, defaultHeight) : defaultHeight;

  useEffect(() => {
    fetchSettings().then(
      (settings) => setDefaultHeight(settings.defaultHeight),
      (error: Error) => setProblem(error.message),
    );
  }, []);

  async function changeDefaultHeight(height: DefaultHeight) {
    try {
      setDefaultHeight((await saveSettings({ defaultHeight: height })).defaultHeight);
    } catch (error) {
      setProblem((error as Error).message);
    }
  }

  /** Forgets what was read and chosen for the address before. */
  function startOver(next: Lookup) {
    latest.current++;
    setLookup(next);
    setClip(wholeVideo);
    setPicked(undefined);
    setAdded(null);
    setProblem(null);
  }

  function edit(text: string) {
    setUrl(text);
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
    if (asked === latest.current) setLookup(answer);
  }

  /** Does not wait for the video to be read: until then it is the whole video in the default quality. */
  async function download() {
    if (!clip.segments) return;
    const asked = latest.current;
    setStarting(true);
    setAdded(null);
    setProblem(null);
    try {
      await enqueue({ url: video?.url ?? url, height, segments: clip.segments, ...clip.choices });
      if (asked === latest.current) setAdded(qualityName(height));
    } catch (error) {
      if (asked === latest.current) setProblem((error as Error).message);
    }
    setStarting(false);
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col gap-6 p-6">
      <header className="relative flex flex-wrap items-center gap-2 text-sm">
        <h1 className="mr-auto text-2xl font-bold">AnyMedia</h1>
        <HeaderMenu label="支援網站">
          <SupportedSites />
        </HeaderMenu>
        <HeaderMenu label="設定">
          <div className="space-y-4">
            <DefaultQualityField value={defaultHeight} onChange={(height) => void changeDefaultHeight(height)} />
            <OutputFolder />
            <FileNameSettings />
            <TitleLanguageField
              onChanged={() => video && void lookUp(video.url)}
              onProblem={(reason) => setLookup({ state: 'failed', reason })}
            />
          </div>
        </HeaderMenu>
        <DownloadsMenu />
      </header>
      <main className="flex flex-1 flex-col gap-6">
        <div className="space-y-3">
          <form onSubmit={submit} className="flex flex-wrap gap-2">
            <input
              type="text"
              inputMode="url"
              aria-label="影片網址"
              placeholder="貼上影片網址"
              value={url}
              onChange={(event) => edit(event.target.value)}
              onPaste={paste}
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 max-sm:basis-full"
            />
            {video && (
              <select
                aria-describedby="quality-note"
                aria-label="下載畫質"
                value={String(height)}
                onChange={(event) => setPicked(event.target.value === 'null' ? null : Number(event.target.value))}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 max-sm:flex-1"
              >
                <option value="null">{qualityName(null)}</option>
                {video.qualities.map(({ height }) => (
                  <option key={height} value={height}>
                    {qualityName(height)}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => void download()}
              disabled={starting || url.trim() === '' || !clip.segments}
              className="rounded-lg bg-sky-600 px-4 py-2 font-medium disabled:opacity-50 max-sm:flex-1"
            >
              {clip.segments?.length === 0 ? '下載影片' : '下載片段'}
            </button>
          </form>
          {lookup.state === 'idle' && url.trim() !== '' && (
            <p className="text-sm text-slate-400">按 Enter 讀取影片，或直接下載（{qualityName(defaultHeight)}）。</p>
          )}
          {lookup.state === 'loading' && (
            <div className="flex items-center gap-2 text-sm">
              <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-slate-600 border-t-sky-400" />
              <p role="status">讀取中…</p>
              {!added && <p className="text-slate-400">不想等可以直接下載（{qualityName(defaultHeight)}）。</p>}
            </div>
          )}
          {added && (
            <p role="status" className="text-sm text-sky-300">
              已加入下載（{added}），點右上角的下載圖示查看進度。
            </p>
          )}
          {problem && <ErrorAlert>{problem}</ErrorAlert>}
          {video && (
            <p id="quality-note" className="text-sm text-slate-400">
              較高畫質（通常高於 1080p）可能是 VP9 / AV1 編碼，QuickTime 可能無法播放。
            </p>
          )}
        </div>
        {lookup.state === 'failed' && <ErrorAlert>{lookup.reason}</ErrorAlert>}
        {video && <VideoCard video={video} onClipChange={setClip} />}
        <ToolStatus />
      </main>
    </div>
  );
}
