import type { VideoInfo } from '../shared/api.ts';
import { DownloadPanel } from './DownloadPanel.tsx';
import { formatDuration } from './formatDuration.ts';

export function VideoCard({ video }: { video: VideoInfo }) {
  return (
    <article className="overflow-hidden rounded-xl border border-slate-700 bg-slate-900">
      {video.thumbnailUrl && (
        <img src={video.thumbnailUrl} alt={video.title} referrerPolicy="no-referrer" className="w-full object-cover" />
      )}
      <div className="space-y-3 p-4">
        <h2 className="text-lg font-semibold">{video.title}</h2>
        <p className="text-sm text-slate-400">
          長度 <span>{video.durationSeconds === null ? '未知' : formatDuration(video.durationSeconds)}</span>
        </p>
        <div>
          <h3 className="mb-2 text-sm text-slate-400">可用畫質</h3>
          {video.qualities.length === 0 ? (
            <p className="text-sm">網站未提供畫質資訊，只有預設畫質。</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {video.qualities.map(({ height }) => (
                <li key={height} className="rounded-md bg-slate-800 px-2 py-1 text-sm">
                  {height}p
                </li>
              ))}
            </ul>
          )}
        </div>
        <DownloadPanel video={video} />
      </div>
    </article>
  );
}
