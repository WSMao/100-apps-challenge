/** The bordered list of Workspace rows, the same in Home, Recent and Drafts (#174, #177). */

import React from 'react';

export const ProjectRowList: React.FC<{ isDark: boolean; labelledBy: string; children: React.ReactNode }> = ({
  isDark,
  labelledBy,
  children,
}) => (
  <ul
    role="listbox"
    aria-labelledby={labelledBy}
    className={`divide-y rounded-2xl border overflow-hidden ${isDark ? 'divide-slate-800/60 border-slate-800/80' : 'divide-slate-200 border-slate-200'}`}
  >
    {children}
  </ul>
);
