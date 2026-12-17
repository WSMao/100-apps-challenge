/**
 * The `同步狀態` of the open cloud project (#323): synced, syncing, offline or unsynced changes.
 * Shown for cloud projects only; a File project's save status stays in `SaveNotices`.
 */
import React from 'react';
import { Cloud, CloudOff, RefreshCw, CloudUpload } from 'lucide-react';
import { getCloudSync, useCloudSyncStatus } from '../../cloud/cloudSync.ts';
import { useMessages } from '../../i18n/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';

export const CloudSyncBadge: React.FC = () => {
  const m = useMessages();
  const location = useProjectStore((s) => s.projectLocation);
  const projectId = useProjectStore((s) => s.project.id);
  const status = useCloudSyncStatus(projectId);
  if (location.kind !== 'cloud' || !status) return null;

  const newer = status === 'unsynced' && getCloudSync()?.isBlockedByNewerCloud(projectId);
  const Icon = { synced: Cloud, syncing: RefreshCw, offline: CloudOff, unsynced: CloudUpload }[status];
  const tone = status === 'synced' ? 'text-emerald-500' : status === 'syncing' ? 'text-sky-500' : 'text-amber-500';
  return (
    <span
      role="status"
      data-testid="cloud-sync-status"
      data-sync-status={status}
      title={newer ? m.cloudSync.title.newerCloud : m.cloudSync.title[status]}
      className={`ml-2 inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${tone}`}
    >
      <Icon className={`w-3.5 h-3.5 ${status === 'syncing' ? 'animate-spin' : ''}`} />
      <span className="hidden sm:inline">{m.cloudSync[status]}</span>
    </span>
  );
};
