import { useEffect, useRef, useState } from 'react';
import type { Download } from '../shared/api.ts';
import { isActive, useDownloadQueue } from './downloadQueue.ts';
import { DownloadList } from './DownloadList.tsx';
import { HeaderMenu } from './HeaderMenu.tsx';
import { icons } from './icons.tsx';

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

/** Like a browser's: a ring fills while downloading. */
function DownloadIcon({ progress }: { progress: number | null }) {
  if (progress === null) return icons.download;
  return (
    <svg aria-hidden="true" viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="3" className="size-6 shrink-0">
      <circle cx="18" cy="18" r="16" className="stroke-line" />
      <circle
        cx="18"
        cy="18"
        r="16"
        transform="rotate(-90 18 18)"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - progress / 100)}
        className="stroke-accent transition-[stroke-dashoffset]"
      />
      <path d="M18 10v12m-5-5 5 5 5-5M12 26h12" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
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
      ? ['!', 'bg-red-700 text-white']
      : active.length > 0
        ? [String(active.length), 'bg-accent text-ground']
        : completed > 0
          ? ['✓', 'bg-accent text-ground']
          : [null, ''];

  return (
    <HeaderMenu
      label="下載項目"
      status={status.join('，')}
      onOpenChange={setOpen}
      icon={<DownloadIcon progress={progress} />}
      badge={
        badge && (
          <span aria-hidden="true" className={`min-w-5.5 rounded-full px-1.5 text-center text-[13px] leading-5.5 font-bold ${tone}`}>
            {badge}
          </span>
        )
      }
    >
      <DownloadList downloads={downloads} problem={problem} />
    </HeaderMenu>
  );
}
