import { useEffect, useState } from 'react';
import type { HistoryItem } from '../shared/api.ts';
import { fetchHistory } from './api.ts';

export function HistoryPanel() {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // Asked again while shown, so a download that finishes meanwhile shows up.
  useEffect(() => {
    const load = () =>
      fetchHistory().then(
        (history) => {
          setItems(history);
          setProblem(null);
        },
        (error: Error) => setProblem(error.message),
      );
    void load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, []);

  return (
    <>
      {problem && <p className="text-red-300">{problem}</p>}
      {items?.length === 0 && <p>還沒有下載紀錄。</p>}
      <ul className="divide-y divide-slate-700">
        {items?.map((item) => (
          <li key={item.id} className="py-2 break-all first:pt-0 last:pb-0">
            <p className="font-medium">{item.title}</p>
            <p>{item.filePath}</p>
            <a href={item.url} target="_blank" rel="noreferrer" className="text-sky-400 underline">
              {item.url}
            </a>
            <p className="text-slate-400">{new Date(item.savedAt).toLocaleString()}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
