import { useState, type FormEvent } from 'react';
import type { VideoInfo } from '../shared/api.ts';
import { fetchVideoInfo } from './api.ts';
import { DownloadQueue } from './DownloadQueue.tsx';
import { ErrorAlert } from './ErrorAlert.tsx';
import { HistoryPanel } from './HistoryPanel.tsx';
import { SettingsPanel } from './SettingsPanel.tsx';
import { SupportedSites } from './SupportedSites.tsx';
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

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLookup({ state: 'loading' });
    try {
      setLookup({ state: 'found', video: await fetchVideoInfo(url) });
    } catch (error) {
      setLookup({ state: 'failed', reason: (error as Error).message });
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-6 p-6">
      <h1 className="text-2xl font-bold">AnyMedia</h1>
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
      <SupportedSites />
      {lookup.state === 'loading' && <p role="status">讀取中…</p>}
      {lookup.state === 'failed' && <ErrorAlert>{lookup.reason}</ErrorAlert>}
      {lookup.state === 'found' && <VideoCard video={lookup.video} />}
      <DownloadQueue />
      <SettingsPanel />
      <HistoryPanel />
      <ToolStatus />
    </main>
  );
}
