import { useEffect, useState, type FormEvent } from 'react';
import { fetchSettings, saveSettings } from './api.ts';
import { ErrorAlert } from './ErrorAlert.tsx';

/** Where finished files are saved, and a way to change it. */
export function OutputFolder() {
  const [folder, setFolder] = useState('');
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    fetchSettings()
      .then((settings) => setFolder(settings.outputDir))
      .catch((error: Error) => setProblem(error.message));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaved(false);
    setProblem(null);
    try {
      setFolder((await saveSettings({ outputDir: folder })).outputDir);
      setSaved(true);
    } catch (error) {
      setProblem((error as Error).message);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <label className="block font-semibold">
        輸出資料夾
        <span className="mt-2 flex gap-2 font-normal">
          <input
            type="text"
            value={folder}
            onChange={(event) => {
              setFolder(event.target.value);
              setSaved(false);
            }}
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-base text-slate-100"
          />
          <button
            type="submit"
            aria-label="儲存資料夾"
            disabled={folder.trim() === ''}
            className="rounded-lg bg-slate-700 px-4 py-2 font-medium text-slate-100 disabled:opacity-50"
          >
            儲存
          </button>
        </span>
      </label>
      {saved && <p className="text-sm">資料夾已更新</p>}
      {problem && <ErrorAlert>{problem}</ErrorAlert>}
    </form>
  );
}
