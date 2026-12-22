import { useEffect, useState } from 'react';
import type { HistoryEntry } from '../shared/api.ts';
import { fetchHistory } from './api.ts';

export function HistoryPanel() {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // Asked again while open, so a download that finishes meanwhile shows up.
  useEffect(() => {
    if (!open) return;
    const load = () =>
      fetchHistory().then(
        (history) => {
          setEntries(history);
          setProblem(null);
        },
        (error: Error) => setProblem(error.message),
      );
    void load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [open]);

  return (
    <section aria-label="下載紀錄">
      <details onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer text-sm text-slate-400">下載紀錄</summary>
        {problem && <p className="mt-2 text-sm text-red-300">{problem}</p>}
        {entries?.length === 0 && <p className="mt-2 text-sm">還沒有下載紀錄。</p>}
        <ul className="mt-2 space-y-2">
          {entries?.map((entry) => (
            <li key={entry.id} className="rounded-lg border border-slate-700 bg-slate-900 p-3 text-sm break-all">
              <p className="font-medium">{entry.title}</p>
              <p>{entry.filePath}</p>
              <a href={entry.url} target="_blank" rel="noreferrer" className="text-sky-400 underline">
                {entry.url}
              </a>
              <p className="text-slate-400">{new Date(entry.savedAt).toLocaleString()}</p>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
