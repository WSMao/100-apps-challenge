/**
 * Home folder UI (#140): a row in Settings to choose / change / remove it, and the Home section of
 * the Workspace window listing its project files (read fresh from disk each time it opens).
 */

import React, { useCallback, useEffect, useState } from 'react';
import { FolderOpen, RefreshCw } from 'lucide-react';
import { getHomeFolder, type HomeFile, type HomeStatus } from '../../workspace/homeFolder.ts';
import { getProjectFiles } from '../../workspace/projectFiles.ts';
import { confirmLeavingCurrentProject } from '../../workspace/leaveDraft.ts';
import { notify } from '../../workspace/notify.ts';
import { openProjectInNewTab, opensInNewTab } from '../../workspace/workspaceNavigation.ts';

function useHome() {
  const [supported, setSupported] = useState(false);
  const [status, setStatus] = useState<HomeStatus>({ kind: 'unset' });
  const [files, setFiles] = useState<HomeFile[]>([]);

  const refresh = useCallback(async () => {
    const home = await getHomeFolder();
    setSupported(home.supported);
    setStatus(await home.getStatus());
    setFiles(await home.listFiles());
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = (action: (home: Awaited<ReturnType<typeof getHomeFolder>>) => Promise<unknown>) => async () => {
    await action(await getHomeFolder());
    await refresh();
  };
  return {
    supported,
    status,
    files,
    choose: run((home) => home.choose()),
    reconnect: run((home) => home.reconnect()),
    clear: run((home) => home.clear()),
  };
}

const smallButton = (isDark: boolean) =>
  `px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${isDark ? 'bg-slate-800 hover:bg-slate-700' : 'bg-slate-100 hover:bg-slate-200'}`;

/** Settings → General: where the Home folder is, with choose / change / remove. */
export const HomeFolderSetting: React.FC<{ isDark: boolean }> = ({ isDark }) => {
  const { supported, status, choose, reconnect, clear } = useHome();
  if (!supported) return null;
  return (
    <div data-testid="home-folder-setting">
      <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">Home 資料夾</label>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-sm flex items-center gap-1.5 mr-auto" data-testid="home-folder-name">
          <FolderOpen className="w-4 h-4 text-amber-500" />
          {status.kind === 'unset' ? '尚未設定' : status.folderName}
        </span>
        {status.kind === 'needs-reconnect' && (
          <button type="button" onClick={() => void reconnect()} className={smallButton(isDark)} data-testid="home-folder-reconnect">
            重新連接 Home
          </button>
        )}
        <button type="button" onClick={() => void choose()} className={smallButton(isDark)} data-testid="home-folder-choose">
          {status.kind === 'unset' ? '選擇資料夾' : '更換'}
        </button>
        {status.kind !== 'unset' && (
          <button type="button" onClick={() => void clear()} className={smallButton(isDark)} data-testid="home-folder-clear">
            移除
          </button>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-400">⌘S 另存新檔時會預設開在這個資料夾，Workspace 會列出裡面的專案檔。</p>
    </div>
  );
};

/** Workspace window: the project files in Home. */
export const HomePanel: React.FC<{ isDark: boolean; currentProjectId: string; onOpened: () => void }> = ({
  isDark,
  onOpened,
}) => {
  const { supported, status, files, choose, reconnect } = useHome();
  if (!supported) return null;
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  const open = async (file: HomeFile, event: React.MouseEvent) => {
    if (opensInNewTab(event)) {
      // ⌘/Ctrl + click (#141): stage the file into IndexedDB so the new tab can open it by id.
      const projectId = await (await getProjectFiles()).stageFileHandle(file.handle);
      if (projectId) openProjectInNewTab(projectId);
      else notify(`找不到「${file.name}」`);
      return;
    }
    if (!(await confirmLeavingCurrentProject())) return; // #137
    const result = await (await getProjectFiles()).openFileHandle(file.handle);
    if (result === 'opened') onOpened();
    else if (result === 'missing') notify(`找不到「${file.name}」`);
  };

  return (
    <section data-testid="home-panel" aria-labelledby="home-panel-title" className="space-y-2">
      <div className="flex items-baseline justify-between px-1">
        <h4 id="home-panel-title" className="text-sm font-semibold">
          Home{status.kind !== 'unset' ? `（${status.folderName}）` : ''}
        </h4>
      </div>
      {status.kind === 'unset' && (
        <div className={`text-xs px-1 py-2 flex items-center gap-3 ${muted}`}>
          <span>選一個資料夾當作 Home，這裡會列出裡面的專案檔。</span>
          <button type="button" onClick={() => void choose()} className={smallButton(isDark)} data-testid="home-panel-choose">
            選擇資料夾
          </button>
        </div>
      )}
      {status.kind === 'needs-reconnect' && (
        <div className={`text-xs px-1 py-2 flex items-center gap-3 ${muted}`}>
          <span>需要重新授權才能讀取 Home 資料夾。</span>
          <button type="button" onClick={() => void reconnect()} className={`${smallButton(isDark)} flex items-center gap-1`} data-testid="home-panel-reconnect">
            <RefreshCw className="w-3 h-3" /> 重新連接 Home
          </button>
        </div>
      )}
      {status.kind === 'ready' && files.length === 0 && (
        <p className={`text-xs px-1 py-2 ${muted}`} data-testid="home-empty">
          這個資料夾裡還沒有專案檔。
        </p>
      )}
      {status.kind === 'ready' && files.length > 0 && (
        <ul className={`divide-y rounded-2xl border overflow-hidden ${isDark ? 'divide-slate-800/60 border-slate-800/80' : 'divide-slate-200 border-slate-200'}`}>
          {files.map((file) => (
            <li key={file.name}>
              <button
                type="button"
                onClick={(event) => void open(file, event)}
                title="點擊在這個分頁開啟；⌘／Ctrl + 點擊開新分頁"
                className={`w-full text-left px-4 py-2.5 cursor-pointer ${isDark ? 'hover:bg-slate-800/50' : 'hover:bg-slate-50'}`}
                data-testid={`home-file-${file.name}`}
              >
                <div className="font-medium text-sm truncate">{file.name.replace(/\.neuro\.json$/i, '')}</div>
                <div className={`text-xs mt-0.5 ${muted}`}>修改於 {new Date(file.lastModified).toLocaleString()}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
