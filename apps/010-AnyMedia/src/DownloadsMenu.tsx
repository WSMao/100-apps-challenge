import { useEffect, useRef, useState } from 'react';
import type { Download } from '../shared/api.ts';
import { isActive, useDownloadQueue } from './downloadQueue.ts';
import { DownloadList } from './DownloadList.tsx';
import { HeaderMenu } from './HeaderMenu.tsx';

/** Downloads that ended while the list was closed, until it is opened. */
function useUnseen(downloads: Download[] | null, open: boolean): Download[] {
  const [unseen, setUnseen] = useState<string[]>([]);
  const before = useRef<Download[] | null>(null);

  useEffect(() => {
    if (open) setUnseen([]);
  }, [open]);

  useEffect(() => {
    const known = before.current;
    before.current = downloads;
    // What had ended before the page was opened is not news.
    if (!known || !downloads || open) return;
    const ended = downloads.filter((download) => {
      const earlier = known.find(({ id }) => id === download.id);
      return !isActive(download) && (!earlier || isActive(earlier));
    });
    if (ended.length > 0) setUnseen((ids) => [...ids, ...ended.map(({ id }) => id)]);
  }, [downloads, open]);

  return (downloads ?? []).filter(({ id }) => unseen.includes(id));
}

const circumference = 2 * Math.PI * 16;

/** Like a browser's: a ring fills while downloading, and a badge counts what is left. */
function DownloadIcon({ progress, badge, tone }: { progress: number | null; badge: string | null; tone: string }) {
  return (
    <span aria-hidden="true" className="relative block size-9">
      <svg viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="2.5" className="size-full">
        {progress !== null && (
          <>
            <circle cx="18" cy="18" r="16" className="stroke-slate-700" />
            <circle
              cx="18"
              cy="18"
              r="16"
              transform="rotate(-90 18 18)"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - progress / 100)}
              className="stroke-sky-400 transition-[stroke-dashoffset]"
            />
          </>
        )}
        <path d="M18 9.5v11m-4.5-4.5 4.5 4.5 4.5-4.5M11.5 25.5h13" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {badge !== null && (
        <span className={`absolute -top-1 -right-1 min-w-4 rounded-full px-1 text-center text-xs leading-4 font-bold ${tone}`}>
          {badge}
        </span>
      )}
    </span>
  );
}

/** Everything being downloaded and everything downloaded before, behind one button. */
export function DownloadsMenu() {
  const { downloads, problem } = useDownloadQueue();
  const [open, setOpen] = useState(false);
  const unseen = useUnseen(downloads, open);
  const active = (downloads ?? []).filter(isActive);
  const running = active.find(({ status }) => status === 'downloading');
  const progress = active.length > 0 ? (running?.progress ?? 0) : null;
  const failed = unseen.filter(({ status }) => status === 'failed').length;
  const completed = unseen.filter(({ status }) => status === 'completed').length;

  const status = [
    active.length > 0 && `${active.length} 個進行中，目前 ${progress}%`,
    failed > 0 && `${failed} 個下載失敗`,
    completed > 0 && `${completed} 個下載完成`,
  ].filter(Boolean);
  const [badge, tone] =
    failed > 0
      ? ['!', 'bg-red-600']
      : active.length > 0
        ? [String(active.length), 'bg-sky-600']
        : completed > 0
          ? ['✓', 'bg-emerald-700']
          : [null, ''];

  return (
    <HeaderMenu
      label="下載項目"
      status={status.join('，')}
      onOpenChange={setOpen}
      icon={<DownloadIcon progress={progress} badge={badge} tone={tone} />}
    >
      <DownloadList downloads={downloads} problem={problem} />
    </HeaderMenu>
  );
}
