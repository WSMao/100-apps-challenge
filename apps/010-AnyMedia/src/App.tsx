import { useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import type { VideoInfo } from '../shared/api.ts';
import { fetchVideoInfo } from './api.ts';
import { DownloadsMenu } from './DownloadsMenu.tsx';
import { ErrorAlert } from './ErrorAlert.tsx';
import { FileNameSettings } from './FileNameSettings.tsx';
import { HeaderMenu } from './HeaderMenu.tsx';
import { SupportedSites } from './SupportedSites.tsx';
import { TitleLanguageField } from './TitleLanguageField.tsx';
import { ToolStatus } from './ToolStatus.tsx';
import { VideoCard } from './VideoCard.tsx';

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

  function submit(event: FormEvent) {
    event.preventDefault();
    void lookUp(url);
  }

  /** A pasted address takes the place of the one before it and is read at once. */
  function paste(event: ClipboardEvent) {
    const text = event.clipboardData.getData('text').trim();
    if (!isWebAddress(text)) return;
    event.preventDefault();
    setUrl(text);
    void lookUp(text);
  }

  async function lookUp(url: string) {
    const asked = ++latest.current;
    setLookup({ state: 'loading' });
    let answer: Lookup;
    try {
      answer = { state: 'found', video: await fetchVideoInfo(url) };
    } catch (error) {
      answer = { state: 'failed', reason: (error as Error).message };
    }
    // Another address may have been pasted meanwhile; only the last one counts.
    if (asked === latest.current) setLookup(answer);
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col gap-6 p-6">
      <header className="relative flex flex-wrap items-center gap-2 text-sm">
        <h1 className="mr-auto text-2xl font-bold">AnyMedia</h1>
        <TitleLanguageField
          onChanged={() => lookup.state === 'found' && void lookUp(lookup.video.url)}
          onProblem={(reason) => setLookup({ state: 'failed', reason })}
        />
        <HeaderMenu label="支援網站">
          <SupportedSites />
        </HeaderMenu>
        <HeaderMenu label="設定">
          <FileNameSettings />
        </HeaderMenu>
        <DownloadsMenu />
      </header>
      <main className="flex flex-1 flex-col gap-6">
        <form onSubmit={submit} className="flex gap-2">
          <input
            type="text"
            inputMode="url"
            aria-label="影片網址"
            placeholder="貼上影片網址"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            onPaste={paste}
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2"
          />
          <button
            type="submit"
            disabled={lookup.state === 'loading' || url.trim() === ''}
            className="rounded-lg bg-sky-600 px-4 py-2 font-medium disabled:opacity-50"
          >
            讀取影片
          </button>
        </form>
        {lookup.state === 'loading' && (
          <p role="status" className="flex items-center gap-2">
            <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-slate-600 border-t-sky-400" />
            讀取中…
          </p>
        )}
        {lookup.state === 'failed' && <ErrorAlert>{lookup.reason}</ErrorAlert>}
        {lookup.state === 'found' && <VideoCard video={lookup.video} />}
        <ToolStatus />
      </main>
    </div>
  );
}
