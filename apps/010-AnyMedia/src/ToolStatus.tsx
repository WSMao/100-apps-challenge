import { useEffect, useState } from 'react';
import type { ToolsStatus } from '../shared/api.ts';
import { fetchTools } from './api.ts';

function Missing({ tool }: { tool: 'yt-dlp' | 'ffmpeg' }) {
  return (
    <p className="rounded-lg border border-amber-700 bg-amber-950 p-3 text-amber-200">
      找不到 {tool}。請在終端機執行 <code className="select-all">brew install {tool}</code> 安裝，再重新整理頁面。
    </p>
  );
}

/** The external tools the app runs: their version and how to keep them up to date. */
export function ToolStatus() {
  const [tools, setTools] = useState<ToolsStatus | null>(null);

  useEffect(() => {
    // Nothing is shown when the service cannot be asked; looking up a video reports that.
    fetchTools().then(setTools, () => {});
  }, []);

  // Its place is kept, so that the page does not jump when the answer comes.
  if (!tools) return <div className="h-[53px]" />;
  return (
    <section aria-label="外部工具" className="mx-7 space-y-2 border-t border-line py-4 text-sm text-muted">
      {!tools.ytDlp.installed && <Missing tool="yt-dlp" />}
      {!tools.ffmpeg.installed && <Missing tool="ffmpeg" />}
      {tools.ytDlp.installed && (
        <p>
          yt-dlp 版本 {tools.ytDlp.version ?? '未知'}。網站改版導致讀取失敗時，可在終端機執行{' '}
          <code className="select-all">brew upgrade yt-dlp</code> 更新。
        </p>
      )}
    </section>
  );
}
