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
import { openProjectInNewTab } from '../../workspace/workspaceNavigation.ts';
import { homeRows, type WorkspaceRow } from '../../workspace/workspaceRows.ts';
import { db } from '../../db/index.ts';
import { ProjectRow } from './ProjectRow.tsx';
import { useWorkspaceRefresh } from './WorkspaceSelection.tsx';
import { rowMenuItems, saveRowDetails } from './rowActions.ts';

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
    refresh,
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
      <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">Home folder</label>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-sm flex items-center gap-1.5 mr-auto" data-testid="home-folder-name">
          <FolderOpen className="w-4 h-4 text-amber-500" />
          {status.kind === 'unset' ? 'Not set' : status.folderName}
        </span>
        {status.kind === 'needs-reconnect' && (
          <button type="button" onClick={() => void reconnect()} className={smallButton(isDark)} data-testid="home-folder-reconnect">
            Reconnect Home
          </button>
        )}
        <button type="button" onClick={() => void choose()} className={smallButton(isDark)} data-testid="home-folder-choose">
          {status.kind === 'unset' ? 'Choose Folder' : 'Change'}
        </button>
        {status.kind !== 'unset' && (
          <button type="button" onClick={() => void clear()} className={smallButton(isDark)} data-testid="home-folder-clear">
            Remove
          </button>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-400">Saving with ⌘S starts in this folder, and the Workspace lists the project files in it.</p>
    </div>
  );
};

/**
 * Workspace window: the project files in Home, as Workspace rows (#174). Their menu (#175) has no
 * Delete (they are files on disk); a file's name is its project's name, so only the description
 * can be edited here.
 */
export const HomePanel: React.FC<{ isDark: boolean; currentProjectId: string; onOpened: () => void }> = ({
  isDark,
  currentProjectId,
  onOpened,
}) => {
  const { supported, status, files, choose, reconnect, refresh } = useHome();
  const [rows, setRows] = useState<WorkspaceRow[]>([]);
  const { version, refreshAll } = useWorkspaceRefresh();
  useEffect(() => {
    if (version > 0) void refresh();
  }, [version, refresh]);
  useEffect(() => {
    if (status.kind !== 'ready') {
      setRows([]);
      return;
    }
    let alive = true;
    void homeRows(db, status.folderName, files, currentProjectId).then((next) => alive && setRows(next));
    return () => {
      alive = false;
    };
  }, [status, files, currentProjectId]);

  if (!supported) return null;
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  const open = async (file: HomeFile, newTab: boolean) => {
    if (newTab) {
      // ⌘/Ctrl + click (#141): stage the file into IndexedDB so the new tab can open it by id.
      const projectId = await (await getProjectFiles()).stageFileHandle(file.handle);
      if (projectId) openProjectInNewTab(projectId);
      else notify(`Cannot find "${file.name}"`);
      return;
    }
    if (!(await confirmLeavingCurrentProject())) return; // #137
    const result = await (await getProjectFiles()).openFileHandle(file.handle);
    if (result === 'opened') onOpened();
    else if (result === 'missing') notify(`Cannot find "${file.name}"`);
  };
  // Rows are rebuilt after `files` changes: a row of a file no longer listed does nothing (#178).
  const fileOf = (row: WorkspaceRow) => files.find((file) => file.name === row.fileName);

  return (
    <section data-testid="home-panel" aria-labelledby="home-panel-title" className="space-y-2">
      <div className="flex items-baseline justify-between px-1">
        <h4 id="home-panel-title" className="text-lg font-semibold">
          Home{status.kind !== 'unset' ? ` (${status.folderName})` : ''}
        </h4>
      </div>
      {status.kind === 'unset' && (
        <div className={`text-sm px-1 py-2 flex items-center gap-3 ${muted}`}>
          <span>Choose a folder as Home to list its project files here.</span>
          <button type="button" onClick={() => void choose()} className={smallButton(isDark)} data-testid="home-panel-choose">
            Choose Folder
          </button>
        </div>
      )}
      {status.kind === 'needs-reconnect' && (
        <div className={`text-sm px-1 py-2 flex items-center gap-3 ${muted}`}>
          <span>Allow access again to read the Home folder.</span>
          <button type="button" onClick={() => void reconnect()} className={`${smallButton(isDark)} flex items-center gap-1`} data-testid="home-panel-reconnect">
            <RefreshCw className="w-3 h-3" /> Reconnect Home
          </button>
        </div>
      )}
      {status.kind === 'ready' && files.length === 0 && (
        <p className={`text-sm px-1 py-2 ${muted}`} data-testid="home-empty">
          No project files in this folder yet.
        </p>
      )}
      {status.kind === 'ready' && rows.length > 0 && (
        <ul
          role="listbox"
          aria-labelledby="home-panel-title"
          className={`divide-y rounded-2xl border overflow-hidden ${isDark ? 'divide-slate-800/60 border-slate-800/80' : 'divide-slate-200 border-slate-200'}`}
        >
          {rows.map((row) => {
            const testId = `home-file-${row.fileName}`;
            const openRow = (newTab: boolean) => {
              const file = fileOf(row);
              if (file) void open(file, newTab);
            };
            // Read the file into the browser first: it may have changed on disk since.
            const ensureProjectId = async () => {
              const file = fileOf(row);
              return file ? (await getProjectFiles()).stageFileHandle(file.handle) : null;
            };
            return (
              <ProjectRow
                key={row.key}
                row={row}
                isDark={isDark}
                testId={testId}
                onOpen={openRow}
                menuItems={rowMenuItems({ row, testId, open: openRow, ensureProjectId, refreshAll })}
                onSaveDescription={async (description) => {
                  const saved = await saveRowDetails(ensureProjectId, { description });
                  refreshAll();
                  return saved;
                }}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
};
