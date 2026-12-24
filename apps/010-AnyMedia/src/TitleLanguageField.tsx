import { useEffect, useState } from 'react';
import { titleLanguages, type TitleLanguage } from '../shared/titleLanguage.ts';
import { fetchSettings, saveSettings } from './api.ts';
import { HelpNote } from './HelpNote.tsx';

/** Which language to ask sites for titles in. A site without it gives the title it has. */
export function TitleLanguageField({ onChanged, onProblem }: { onChanged(): void; onProblem(reason: string): void }) {
  const [language, setLanguage] = useState<TitleLanguage | null>(null);

  useEffect(() => {
    // Not shown when the service cannot be asked; looking up a video reports that.
    fetchSettings().then((settings) => setLanguage(settings.titleLanguage), () => {});
  }, []);

  async function choose(titleLanguage: TitleLanguage) {
    try {
      setLanguage((await saveSettings({ titleLanguage })).titleLanguage);
      onChanged();
    } catch (error) {
      onProblem((error as Error).message);
    }
  }

  if (!language) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <label className="flex items-center gap-2 font-semibold">
        標題語言
        <select
          value={language}
          onChange={(event) => void choose(event.target.value as TitleLanguage)}
          className="rounded-lg border border-slate-600 bg-slate-950 px-2 py-1 font-normal"
        >
          {titleLanguages.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <HelpNote about="標題語言">來源網站有這個語言的標題時會套用，否則使用原始標題。</HelpNote>
    </div>
  );
}
