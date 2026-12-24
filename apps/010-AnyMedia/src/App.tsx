import { useState, type FormEvent } from 'react';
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

export function App() {
  const [url, setUrl] = useState('');
  const [lookup, setLookup] = useState<Lookup>({ state: 'idle' });

  function submit(event: FormEvent) {
    event.preventDefault();
    void lookUp(url);
  }

  async function lookUp(url: string) {
    setLookup({ state: 'loading' });
    try {
      setLookup({ state: 'found', video: await fetchVideoInfo(url) });
    } catch (error) {
      setLookup({ state: 'failed', reason: (error as Error).message });
    }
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
        {lookup.state === 'loading' && <p role="status">讀取中…</p>}
        {lookup.state === 'failed' && <ErrorAlert>{lookup.reason}</ErrorAlert>}
        {lookup.state === 'found' && <VideoCard video={lookup.video} />}
        <ToolStatus />
      </main>
    </div>
  );
}
