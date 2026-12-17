/** The notice after "Upload to cloud" (#324): where it went, with a way to open the new cloud project, or why it failed. */

import React from 'react';
import { X } from 'lucide-react';
import { useObservable } from '../../utils/observableValue.ts';
import { uploadNotice, clearUploadNotice } from '../../workspace/uploadToCloud.ts';
import { getProjectTabs } from '../../workspace/projectTabs.ts';
import { confirmLeavingCurrentProject } from '../../workspace/leaveDraft.ts';
import { notify } from '../../workspace/notify.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { messages, useMessages } from '../../i18n/index.ts';

export const UploadNotices: React.FC = () => {
  const notice = useObservable(uploadNotice);
  const m = useMessages();
  const isDark = useProjectStore((s) => s.themeMode === 'dark');
  if (!notice) return null;

  const open = async (cloudId: string) => {
    if (!(await confirmLeavingCurrentProject())) return;
    const result = await (await getProjectTabs()).openProject(cloudId);
    if (result.status === 'not-found') notify(messages().appMenu.projectNotFound);
    else clearUploadNotice();
  };
  const failure = (reason: 'offline' | 'not-found' | 'unavailable' | 'error', name: string) =>
    reason === 'offline' ? m.upload.offline(name) : reason === 'not-found' ? m.upload.notFound(name) : reason === 'unavailable' ? m.upload.unavailable : m.upload.failed(name);

  return (
    <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[900] w-max max-w-[calc(100%-32px)]">
      <div
        role="status"
        data-testid="upload-notice"
        data-kind={notice.kind}
        className={`flex items-center gap-3 rounded-xl px-4 py-2 text-sm shadow-lg ${
          isDark ? 'bg-amber-900/90 text-amber-50' : 'bg-amber-50 text-amber-900 border border-amber-200'
        }`}
      >
        <span>{notice.kind === 'uploaded' ? m.upload.uploaded(notice.name) : failure(notice.reason, notice.name)}</span>
        {notice.kind === 'uploaded' && (
          <button
            type="button"
            onClick={() => void open(notice.cloudId)}
            className="shrink-0 px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold cursor-pointer"
            data-testid="upload-notice-open"
          >
            {m.upload.open}
          </button>
        )}
        <button
          type="button"
          onClick={clearUploadNotice}
          aria-label={m.upload.dismiss}
          className="shrink-0 p-1 rounded-lg hover:bg-amber-500/20 cursor-pointer"
          data-testid="upload-notice-dismiss"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
