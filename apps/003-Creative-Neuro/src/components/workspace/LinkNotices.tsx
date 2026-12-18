/** The notice shown when a link could not be followed completely (#322). */

import React from 'react';
import { X } from 'lucide-react';
import { useObservable } from '../../utils/observableValue.ts';
import { linkNotice, clearLinkNotice } from '../../workspace/cloudLinks.ts';
import { useMessages } from '../../i18n/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';

export const LinkNotices: React.FC = () => {
  const notice = useObservable(linkNotice);
  const m = useMessages();
  const isDark = useProjectStore((s) => s.themeMode === 'dark');
  if (!notice) return null;
  return (
    <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[900] w-max max-w-[calc(100%-32px)]">
      <div
        role="status"
        data-testid="link-notice"
        data-kind={notice.kind}
        className={`flex items-center gap-3 rounded-xl px-4 py-2 text-sm shadow-lg ${
          isDark ? 'bg-amber-900/90 text-amber-50' : 'bg-amber-50 text-amber-900 border border-amber-200'
        }`}
      >
        <span>{notice.kind === 'page-missing' ? m.links.pageMissing : m.links.projectUnavailable}</span>
        <button
          type="button"
          onClick={clearLinkNotice}
          aria-label={m.links.dismiss}
          className="shrink-0 p-1 rounded-lg hover:bg-amber-500/20 cursor-pointer"
          data-testid="link-notice-dismiss"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
